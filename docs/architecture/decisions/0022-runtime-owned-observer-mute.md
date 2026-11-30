# 0022 — Runtime-owned observer mute mutation

## Status

Accepted.

## Context

The Radiator and tray both need to mute one observer. Sending a whole observer array from either window lets a stale
editor snapshot overwrite a newer mute, and a renderer-only rollback cannot undo an in-memory desktop mutation when
saving the configuration file fails. The tray also has no direct access to the main window's managers.

## Decision

- Add `setObserverMuted(observerId, muted)` to `AppRPCClient`; the tray bridge proxies it to the main owner.
- Resolve the observer by stable ID against the latest configuration at execution time. Change only `muted`; an unknown
  ID returns `not_found` and is never recreated.
- Persist a copy before committing the in-memory configuration. Serialize config mutations in the runtime so concurrent
  mutes cannot lose each other. A save success followed by an observer-refresh failure is reported separately.
- Whole-array `setStore('observables')` saves preserve the runtime's mute values. The Observers editor sends mute changes
  through the dedicated mutation instead of its autosaved snapshot.
- The renderer disables only the pending observer's control, reconciles ambiguous tray timeouts against authoritative
  configuration, and reports failures accessibly. Live observer state remains the source of truth for the projection.

## Consequences

- Muting preserves ordering, credentials, other configuration, operational status, failure counts and notifications.
- Main and tray converge through normal state polling and the next authoritative refresh.
- The mutation is local IPC only; no Rust command or new state-management dependency is added.
