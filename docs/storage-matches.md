# Match history compatibility

`matches.jsonl` is append-only. The game uses `MATCH_RECORD_VERSION = 3` in memory, but writes version 2 on disk so that the existing stable storage adapter can still read every new match.

| Version | Map selection                      | Round country label | Use                         |
| ------- | ---------------------------------- | ------------------- | --------------------------- |
| 1       | `region` includes the airports map | `countryNameRu`     | Existing history            |
| 2       | Separate `map` and `region`        | `countryNameRu`     | Existing history and writes |
| 3       | Separate `map` and `region`        | `countryName`       | Domain model and imports    |

Use `readMatchRecords` for history. It upgrades each legacy row in memory, without rewriting the file. The version 1 map split runs before the country upgrade. A known country ID takes precedence, then an unambiguous stored name (including the old Natural Earth aliases). If neither works, the server uses the stored **target**, never a player's guess, and only when exactly one country contains the point on land. Otherwise the original label survives unchanged.

The canonical English name comes from the current regions dataset or, for territories outside it, the English ISO display name. Statistics, confusion lists, comparisons, pin highlights and replay all use that same key. Neither the interface language nor a bot's reply language changes the key. The upgrade leaves journals, private answers and player names alone.

## Writes and inventory

Only `appendMatchRecord` projects a new match to version 2. It uses the historical country label when the reverse lookup is unambiguous. Otherwise it keeps the supplied name in `countryNameRu`, so that field need not be Russian. The writer validates the serialized row and rejects the append if reading it back would change the supplied match. The write guard sees the actual version 2 payload. Existing rows, including their original labels and journals, are never re-encoded.

The `v1+v2` writer declaration describes the shared archive format, not the reader's version ceiling. `normalizedInventory` compares stored data across builds, not domain objects. Like the stable adapter, it splits version 1 maps for settings and matches but preserves everything else, including country labels and omitted defaults. The guarded exercise checks the disk format separately from the domain records and statistics.

## Safety and recovery

Preflight compares the upgraded input to the schema output so unrecognized fields cannot silently disappear. Conflicting old and new keys are invalid. Only the match reader's version ceiling changes; settings and profiles still use version 2. Snapshot payloads preserve the original bytes. A restored archive goes through the same preflight and read path as a live one.

An imported version 3 row remains version 3 on disk and is not readable by the older build. Compatibility of match appends does not guarantee settings compatibility. Use stable promotion from 0.7.46 to 0.7.47 and preserve the pre-promotion snapshot for recovery. The 0.7.46 reader rejects settings saved with `replyLanguage`, even though the settings version is unchanged. The experimental downgrade path must fail closed rather than discard the field. Keep the adapter, inventory and per-write checks in place. Do not relabel existing records or overwrite a live archive with a pre-upgrade snapshot.
