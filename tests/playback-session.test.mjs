import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { refreshRegistry, registryLinks, registryAllows, updateSourceHealth, sourceHealthPenalty, sourceHealthTier } from '../www/js/source-policy.js';
import { normalizePlaybackOptimization, createHlsPlaybackConfig, configureHlsPlayback } from '../www/js/playback-optimization.js';

// Run the actual player module with small browser/bridge substitutes, so source
// replacement and metadata wiring are exercised together with the saved setting.
const source = (await readFile(new URL('../www/js/player.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?$/gm, '')
    .replace(/^export /gm, '');
const storage = new Map();
const listeners = new Map();
const intervals = new Set();
let nextTimer = 1;
const video = {
    paused: true, currentTime: 0, duration: 3600, muted: false, volume: 1,
    style: {},
    // Browser pause events are queued, so cleanup cannot rely on synchronous onpause.
    pause() { this.paused = true; },
    play() { this.paused = false; this.onplay?.(); return Promise.resolve(); },
    load() {},
    removeAttribute(name) { delete this[name]; }
};
const classList = { add() {}, remove() {} };
class FakeHls {
    static Events = { MANIFEST_PARSED: 'manifest', LEVELS_UPDATED: 'levels', ERROR: 'error' };
    static instances = [];
    static isSupported() { return true; }
    constructor(config) {
        assert.ok(FakeHls.instances.every(instance => instance.destroyed), 'old HLS downloads must stop before a replacement starts');
        this.config = config;
        this.handlers = new Map();
        this.levels = [{ height: 720, width: 1280, bitrate: 2_000_000 }];
        FakeHls.instances.push(this);
    }
    on(event, callback) {
        const callbacks = this.handlers.get(event) || [];
        callbacks.push(callback);
        this.handlers.set(event, callbacks);
    }
    attachMedia(media) { this.media = media; }
    loadSource(url) { this.url = url; }
    emit(event, data) { for (const callback of this.handlers.get(event) || []) callback(event, data); }
    destroy() { this.destroyed = true; }
}
const context = vm.createContext({
    console, Event, URL, Hls: FakeHls,
    normalizePlaybackOptimization, createHlsPlaybackConfig, configureHlsPlayback, refreshRegistry, registryLinks, registryAllows, updateSourceHealth, sourceHealthPenalty, sourceHealthTier,
    DOM: { videoPlayer: video, autoplayOverlay: { classList }, playerNextEpBtn: { classList } },
    document: { getElementById() { return null; } },
    localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key)
    },
    location: { hash: '#details' },
    addEventListener: (name, callback) => listeners.set(name, callback),
    dispatchEvent() {},
    setTimeout: () => nextTimer++, clearTimeout() {},
    setInterval() { const id = nextTimer++; intervals.add(id); return id; },
    clearInterval: id => intervals.delete(id),
    navigateTo(hash) { context.location.hash = hash; },
    getSeriesProgress: () => ({ last_season: 1, last_episode: 2 }),
    getProxyHost: () => 'http://backend.example',
    getDiscoveryLogs: () => '',
    clearPlaybackCompleted() {}, markPlaybackCompleted() {}
});
vm.runInContext(source, context);
const run = code => vm.runInContext(code, context);
// The verified replacement wins the default ranking but yields after failures.
run("savePlaybackSettings({ sourcePreference: 'extractor' })");
const vidfast={server:'VidFast',type:'iframe',url:'https://vidfast.vc/tv/127635/4/2',pairedEpisode:true};
context.verifiedSource=vidfast;
assert.ok(run('getSourceScore(verifiedSource) < getSourceScore({server:"Vidlink",type:"iframe",url:"https://vidlink.pro/tv/127635/4/4"})'));
storage.set('streamy_source_health_v1', JSON.stringify({vidfast:{consecutiveFailures:2,cooldownUntil:Date.now()+60000,lastUpdatedAt:Date.now()}}));
assert.ok(run('getSourceScore(verifiedSource) > getSourceScore({server:"Vidlink",type:"iframe",url:"https://vidlink.pro/tv/127635/4/4"})'));
storage.delete('streamy_source_health_v1');
run('currentPlaybackLinks = [verifiedSource]');
assert.equal(JSON.parse(run('getPlayableSourcePayload()'))[0].pairedEpisode,true);
run('currentPlaybackSeason = 4; currentNextEpisodeTarget = {season:4,episode:8}; verifiedSource.pairedLastEpisode = 8');
assert.equal(JSON.parse(run('getPlayableSourcePayload()'))[0].nextEpisode,9,'a paired file must not autoplay the same pair again');
run('currentPlaybackLinks.push({type:"iframe",url:"https://vidlink.pro/tv/127635/4/7"})');
assert.equal(JSON.parse(run('getPlayableSourcePayload()'))[1].nextEpisode,8,'single-story failover keeps its own next target');
run('verifiedSource.pairedLastEpisode = 38; verifiedSource.pairedSeasonEnd = true; currentNextEpisodeTarget = {season:4,episode:38}');
assert.equal(JSON.parse(run('getPlayableSourcePayload()'))[0].nextEpisode,0,'do not invent an episode beyond the paired season');
run('currentPlaybackLinks = []; currentNextEpisodeTarget = null; currentPlaybackSeason = 0');
// Observed success wins over provider/format defaults; one failure goes below unknowns.
const now=Date.now()-1000;
context.rankLinks=[
 {server:'VidFast (Different episode)',type:'iframe',url:'https://vidfast.vc/tv/127635/4/5'},
 {server:'Vidlink',type:'iframe',url:'https://vidlink.pro/tv/127635/4/9'},
 {server:'Working backup',type:'iframe',url:'https://backup.example/episode'},
 {server:'Untested direct',type:'hls',url:'https://direct.example/episode.m3u8'}
];
storage.set('streamy_source_health_v1',JSON.stringify({
 'vidfast-king-lizard-go-rhino-go':{successes:2,lastStatus:'success',lastUpdatedAt:now,startupMs:2000},
 'vidlink.pro':{successes:20,failures:1,consecutiveFailures:1,lastStatus:'failed',lastUpdatedAt:now},
 'backup.example':{successes:3,lastStatus:'success',lastUpdatedAt:now,startupMs:1000}
}));
assert.equal(run('getSourceHealth(rankLinks[0]).successes'),2,'paired labels share existing provider history');
assert.equal(run('sortStreamLinks(rankLinks).at(-1).server'),'Vidlink','one recent failure belongs below untested sources');
assert.ok(run('getSourceScore(rankLinks[2]) < getSourceScore(rankLinks[3])'),'confirmed playback beats an untested direct source');
context.NativeBridge={getSourceHealth:key=>key==='vidfast.vc'?JSON.stringify({lastStatus:'failed',consecutiveFailures:1,lastUpdatedAt:now+1}):'{}'};
assert.equal(run('sourceHealthTier(getSourceHealth(rankLinks[0]))'),'failed','latest native results override older browser history');
context.NativeBridge=undefined;
run('currentPlaybackLinks = rankLinks');
context.NativeBridge={getSourceHealth:()=>JSON.stringify({lastStatus:'failed',lastUpdatedAt:now+2,cooldownUntil:now+60000})};
assert.equal(run('currentPlaybackLinks.find(link => !isCoolingDown(link))'),undefined);
assert.equal(JSON.parse(run('getPlayableSourcePayload(2)')).length,1,'manual retry remains possible during cooldown');
context.NativeBridge={getSourceHealth:key=>key==='vidfast.vc'?JSON.stringify({lastStatus:'failed',lastUpdatedAt:now+2,cooldownUntil:now+60000}):'{}'};
assert.deepEqual(JSON.parse(run('getPlayableSourcePayload(2)')).map(item=>item.server),
    ['Working backup','Vidlink','Untested direct'],'manual choice first, then eligible sources from both sides');
context.NativeBridge=undefined;
run('activeSourceFilter="healthy"');
assert.equal(run('sourceMatchesActiveFilter(rankLinks[3])'),false,'Working History excludes untested sources');
run('activeSourceFilter="all"');
storage.delete('streamy_source_health_v1');
// Rendering a reordered list must retain the correct source click indices.
const created=[];
context.document.createElement=()=>({children:[],classList,appendChild(child){this.children.push(child);},setAttribute(){}});
context.DOM.serverList={classList,setAttribute(){},appendChild(child){created.push(child);},innerHTML:''};
context.rankLinks[2].server='Confirmed backup';
storage.set('streamy_source_health_v1',JSON.stringify({'backup.example':{successes:1,lastStatus:'success',lastUpdatedAt:now}}));
run('currentPlaybackLinks = rankLinks; renderSourceList(choosePreferredLink(rankLinks))');
assert.match(created[0].children[0].innerHTML,/Confirmed backup/,'visible list puts the confirmed source first');
run('globalThis.realPlaySourceAt=playSourceAt; playSourceAt=(index)=>globalThis.clickedIndex=index');
created[0].children[0].onclick();
assert.equal(context.clickedIndex,2,'click plays the displayed source even after sorting');
run('playSourceAt=globalThis.realPlaySourceAt; currentPlaybackLinks=[]');
storage.delete('streamy_source_health_v1');
// A slow request for an older episode must not overwrite the newer next-episode action.
let episodeProgress = { last_season: 4, last_episode: 1 };
context.getSeriesProgress = () => episodeProgress;
const episodeRequests = [];
context.fetchTVEpisodeList = () => new Promise(resolve => episodeRequests.push(resolve));
context.DOM.nextEpisodeBtn = { classList, innerHTML: '' };
run("currentMovieContext = { id: 42, type: 'tv', title: 'Sample' }");
const olderUpdate = run('updateNextEpisodeButton()');
episodeProgress = { last_season: 4, last_episode: 4 };
const newerUpdate = run('updateNextEpisodeButton()');
episodeRequests[1]([{episode_number: 5}]);
await newerUpdate;
assert.match(context.DOM.nextEpisodeBtn.innerHTML, /S4:E5/);
episodeRequests[0]([{episode_number: 2}]);
await olderUpdate;
assert.match(context.DOM.nextEpisodeBtn.innerHTML, /S4:E5/, 'stale episode lookup must not replace the latest label');
context.getSeriesProgress = () => ({ last_season: 1, last_episode: 2 });
run("currentMovieContext = { id: 42, type: 'movie', title: 'Sample' }");
assert.equal(run('getPlaybackSettings().playbackOptimization'), 'auto');
run("savePlaybackSettings({ playbackOptimization: 'data-saver', autoplayNextEpisode: false })");
assert.equal(run('getPlaybackSettings().playbackOptimization'), 'data-saver');
run("savePlaybackSettings({ sourcePreference: 'direct' })");
assert.equal(run('getPlaybackSettings().playbackOptimization'), 'data-saver');
assert.equal(run('getPlaybackSettings().autoplayNextEpisode'), false);
run("savePlaybackSettings({ playbackOptimization: 'invalid' })");
assert.equal(run('getPlaybackSettings().playbackOptimization'), 'auto');
storage.set('streamy_playback_settings_v1', '{bad json');
assert.equal(run('getPlaybackSettings().playbackOptimization'), 'auto');

run("savePlaybackSettings({ playbackOptimization: 'data-saver' })");
let nativeArgs;
context.NativeBridge = { playStream() {}, playStreamWithMetadata(...args) { nativeArgs = args; } };
run("currentIntroMarker = {startMs: 10000, endMs: 60000}; currentRecapMarker = {startMs: 0, endMs: 9000}; currentMovieContext.type = 'tv'");
run("playNativeVideo('https://cdn.example/master.m3u8', {referer: 'https://host.example', origin: 'https://host.example', cookie: 'session=test'})");
const metadata = JSON.parse(nativeArgs[13]);
assert.equal(metadata.playbackOptimization, 'data-saver');
assert.equal(metadata.introMarker.endMs, 60000);
assert.equal(metadata.recapMarker.endMs, 9000);
assert.equal(nativeArgs[5], 'https://host.example');
assert.equal(nativeArgs[7], 'session=test');
delete context.NativeBridge;
run("currentMovieContext.type = 'movie'; currentPlaybackLinks = [{url:'https://cdn.example/a.m3u8',type:'hls'},{url:'https://cdn.example/b.m3u8',type:'hls'}]");
run('playSourceAt(0)');
const first = FakeHls.instances[0];
first.emit(FakeHls.Events.MANIFEST_PARSED);
assert.equal(first.autoLevelCapping, 0);
assert.equal(intervals.size, 1);
video.currentTime = 95;
run('playSourceAt(1)');
assert.ok(first.destroyed);
assert.equal(intervals.size, 1, 'source changes replace the progress timer');
assert.equal(run('getSavedPlaybackPositionMs()'), 95000, 'source replacement preserves progress');
const second = FakeHls.instances[1];
first.emit(FakeHls.Events.ERROR, { fatal: true, type: 'network' });
assert.equal(run('currentPlaybackSourceIndex'), 1, 'late callbacks cannot fail over the new source');
listeners.get('streamy-stop-web-playback')();
assert.ok(second.destroyed);
assert.equal(intervals.size, 0);
assert.equal(video.onerror, null);
assert.equal(video.onloadedmetadata, null);
assert.equal(video.src, undefined);
listeners.get('streamy-stop-web-playback')();
assert.equal(run('getSavedPlaybackPositionMs()'), 95000, 'empty route cleanup must not erase saved progress');
second.emit(FakeHls.Events.MANIFEST_PARSED);
assert.equal(video.paused, true, 'late manifest callback cannot restart playback after leaving');

// Actual browser events only count a source once playback begins, and a fatal
// error switches once while preserving the live position.
run("currentPlaybackLinks = [{server:'First',url:'https://first.example/a.m3u8',type:'hls'},{server:'Second',url:'https://second.example/b.m3u8',type:'hls'}]");
run('currentPlaybackSourceIndex = -1; sourceHandoffPositionMs = null; playSourceAt(0)');
const failedHls = FakeHls.instances.at(-1);
failedHls.emit(FakeHls.Events.MANIFEST_PARSED);
assert.equal(run("getSourceHealth(currentPlaybackLinks[0]).successes || 0"), 0, 'manifest alone is not playback');
video.onplaying();
assert.equal(run("getSourceHealth(currentPlaybackLinks[0]).successes"), 1);
video.currentTime = 12;
failedHls.emit(FakeHls.Events.ERROR, {fatal:true,type:'network'});
assert.equal(run('currentPlaybackSourceIndex'), 1);
assert.equal(run("getSourceHealth(currentPlaybackLinks[0]).failures"), 1, 'one error must be counted once');
const recoveryHls = FakeHls.instances.at(-1);
recoveryHls.emit(FakeHls.Events.MANIFEST_PARSED);
assert.equal(video.currentTime, 12, 'short playback positions survive failover');
listeners.get('streamy-stop-web-playback')();

context.NativeBridge = { getSourceHealthSummary: () => JSON.stringify({native:{server:'Native source',lastStatus:'buffering',startupMs:3200,bufferCount:4,lastError:'TIMEOUT',lastUpdatedAt:Date.now()}}) };
const report = run('getPlaybackDiagnosticsText()');
assert.match(report, /Native source: buffering; 3\.2s to start; 4 buffering events; last error: TIMEOUT/);
assert.doesNotMatch(report, /URL:/, 'diagnostics must not copy stream URLs');
delete context.NativeBridge;
console.log('Playback settings, native metadata, and browser lifecycle tests passed.');
