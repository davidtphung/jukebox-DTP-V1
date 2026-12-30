# Plan

The core is a **shared jukebox room**: guests add tracks, a server puts every change in one
order, and one host device plays the result as a continuous set.

| Decision | Why |
| --- | --- |
| Clients send *intents*; the server validates, numbers and broadcasts *ops*; everyone runs the same reducer | One order of events, so two people clicking at once can't leave them with different queues |
| Only the host's device makes sound | Spotify needs the host's Premium account, and YouTube needs a visible player |
| Local + local is beat-matched; anything with a streaming source fades or cuts | Streaming audio is protected and never enters the mixer |
| Flow mode reorders inside the round-robin | A better key match must never cost someone their turn |
| The host's files never leave the device; guest uploads go to the host's player and are then deleted | Sharing a file with a room is a choice the uploader makes, once, for one room |
| Sometimes flow mode tries a track at random and logs the odds | Without that, replaying logs cannot say anything honest about a different set of weights |

```
app/
  shared/   types  links  scoring  tuning.json  crossfade  transition  sequencer  room  protocol
  server/   index  room  resolve  uploads  auth  limits  telemetry
  loop/     flow score, replay harness, propose, rollback, guard, CHANGELOG
  src/      sources/  audio/  player/  room/  library/  ui/
  tests/    unit/  e2e/
```

Stages: 1 shared logic, 2 room server, 3 improvement loop, 4 local audio and blending,
5 streaming sources, 6 interface, 7 Jukebox render, 8 end-to-end tests, Lighthouse, README.
