# Match history compatibility

`matches.jsonl` is an append-only history. A single file may contain all three versions:

| Version | Map selection                      | Round country label |
| ------- | ---------------------------------- | ------------------- |
| 1       | `region` includes the airports map | `countryNameRu`     |
| 2       | Separate `map` and `region`        | `countryNameRu`     |
| 3       | Separate `map` and `region`        | `countryName`       |

Use `readMatchRecords` for history. It upgrades each legacy row in memory, without rewriting the file. The version 1 map split runs before the country upgrade. A known country ID takes precedence, then an unambiguous stored name (including the old Natural Earth aliases). If neither works, the server uses the stored **target**, never a player's guess, and only when exactly one country contains the point on land. Otherwise the original label survives unchanged.

The canonical English name comes from the current regions dataset or, for territories outside it, the English ISO display name. Statistics, confusion lists, comparisons, pin highlights and replay all use that same key. Neither the interface language nor a bot's reply language changes the key. The upgrade leaves journals, private answers and player names alone.

## Safety and recovery

Preflight compares the upgraded input to the schema output so unrecognized fields cannot silently disappear. Conflicting old and new keys are invalid. Only the match version ceiling changes; settings and profiles still use version 2. Snapshot payloads preserve the original bytes. A restored archive goes through the same preflight and read path as a live one.

A version 2 reader cannot read newly appended version 3 rows. The storage adapter deliberately rejects an identity transition between different writer formats, even when all existing rows are old. Do not bypass that guard, relabel records or overwrite a live archive with a pre-upgrade snapshot. A reversible live transition would require a separately proven lossless projection.
