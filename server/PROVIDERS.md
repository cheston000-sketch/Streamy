# StreamOS Source Provider Registry

StreamOS can add additional authorized source providers without requiring a new FireTV UI flow. The backend calls provider endpoints, normalizes direct `.m3u8` / `.mp4` links, and sends them to the native player before embed fallbacks.

## Environment Variables

`DIRECT_SOURCE_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for general direct-link providers.

`SFX_SOURCE_ENDPOINTS` or `SFX_PROVIDER_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for SFX-style direct-link providers.

`STREAMEX_SOURCE_ENDPOINTS` or `STREAMEX_PROVIDER_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for StreameX-style direct-link providers.

`CINEMAOS_SOURCE_ENDPOINTS` or `CINEMAOS_PROVIDER_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for CinemaOS-style direct-link providers.

`VID2_SOURCE_ENDPOINTS` or `VID2_PROVIDER_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for Vid2-style direct-link providers.

`VIDPRO_SOURCE_ENDPOINTS` or `VIDPRO_PROVIDER_ENDPOINTS`

Comma-separated or newline-separated endpoint templates for VidPro-style direct-link providers.

`SOURCE_PROVIDER_CONFIG` or `STREAMOS_SOURCE_PROVIDERS`

JSON registry for additional named providers.

```json
[
  {
    "name": "Provider Name",
    "tier": "provider-name",
    "endpoints": [
      "https://provider.example/stream?tmdb={tmdb}&type={type}&title={title}&year={year}&season={season}&episode={episode}"
    ]
  }
]
```

## Supported Template Tokens

`{tmdb}`, `{type}`, `{title}`, `{year}`, `{season}`, `{episode}`

## Supported Response Shapes

Providers may return JSON arrays, nested objects, or newline-separated URLs. StreamOS looks for direct-link fields such as `url`, `file`, `stream`, `playlistUrl`, `hls`, and `mp4`. Optional fields include `provider`, `server`, `quality`, `referer`, `origin`, `cookie`, and `headers`.

Embed-only links are intentionally ignored by the direct-provider registry; browser embed fallbacks remain handled separately by the app.

## Bee-Compatible Presets

`ENABLE_BEE_COMPAT_SOURCES`

Enabled by default. Set to `false` to disable the API-style provider presets found in the BeeTV working package. These are queried in parallel and normalized before iframe fallbacks.

The default presets are vidrock.net/api/{type}/{tmdb} and primesrc.me/api/v1/list_servers. PrimeSrc uses type and tmdb, plus season and episode for series.

Primary embeds are checked against a fixed sample movie on registry requests, at most once every 30 minutes. Probes never use viewer history. Set ENABLE_SOURCE_CHECKS=false to disable. Failed checks lower ranking without blocking manual playback. A successful page response never counts as successful video playback.

## Stremio-Compatible Addons

`STREMIO_ADDON_URLS` or `STREAMOS_STREMIO_ADDONS`

Comma-separated or newline-separated Stremio addon base URLs or `manifest.json` URLs. StreamOS calls `/stream/{type}/{id}.json` and normalizes direct `url`, `file`, `hls`, or `playlistUrl` stream entries.

## Embed replacement check (2026-12-17)

AutoEmbed.pro is retired and filtered from client/backend results. MovieTV API uses documented `/embed/{tmdb}` and `/embed/tv/{tmdb}/{season}/{episode}` routes (https://movietvapi.stream/docs). Registry 3 uses vidsrc.sh for VidSrc and offers 2Embed and VidNest only when backups are enabled. PrimeSrc list_servers metadata without a stream URL is ignored. Existing Vidlink preference is preserved.

## Updating embed sources remotely

The backend publishes a versioned registry at /api/source-registry. The built-in registry is server/source-registry.json. Set SOURCE_REGISTRY_JSON to a complete registry object with a higher integer version to update it on the backend without rebuilding the APK. Set a provider's enabled field to false or add a hostname to disabledHosts to retire it. The app validates HTTPS URLs, caches the last accepted registry for seven days, and uses its packaged providers if no usable registry is available. Keep the full set of intended providers in an override; it replaces the built-in registry.

Native-player successes, buffering and errors are stored locally on the device. A source with two consecutive confirmed errors is demoted for 15 minutes; the viewer can still select it manually. The Cube waits 30 seconds for embedded playback to start before trying the next eligible source.
