# Data services

Live car data reaches packages in two ways:

- **HMI code** (widgets, apps) subscribes to a data topic with `RevisedHMI.data(topic, fn)` or
  `ctx.data(topic, fn)`. The topics are published by `cmu-re-data-bridge`.
- **Native programs** connect to a service directly over a local WebSocket.

| Package | What it is | Serves |
|---|---|---|
| `cmu-re-data-bridge` | HMI data hub (background app, no service of its own) | the topics `nowplaying`, `calls`, `guidance`, `vehicle`, `vehicle.*` |
| `cmu-re-vehicled` | native service `cmu_re_vehicled` | `ws://127.0.0.1:7361`: vehicle data and position |
| `cmu-re-guidanced` | native service `cmu_re_guidanced` | `ws://127.0.0.1:7360`: turn-by-turn guidance |

Both services start with the head unit (`autorun`) and listen on the loopback interface only.
Without clients they wait for a connection and read nothing. A topic whose service is not
installed stays `null`.

## Depending on them

Declare what you use in `mod.yaml`. A widget that reads the `guidance` topic needs the hub and
the guidance service:

```yaml
depends: "cmu-re-data-bridge (>= 0.5.0), cmu-re-guidanced (>= 0.1.0)"
```

| You use | Depend on |
|---|---|
| `nowplaying`, `calls` | `cmu-re-data-bridge (>= 0.5.0)` |
| `guidance` | `cmu-re-data-bridge (>= 0.5.0), cmu-re-guidanced (>= 0.1.0)` |
| `vehicle`, `vehicle.*` | `cmu-re-data-bridge (>= 0.5.0), cmu-re-vehicled (>= 0.1.0)` |
| the vehicle WebSocket from a native program | `cmu-re-vehicled (>= 0.1.0)` |
| the guidance WebSocket from a native program | `cmu-re-guidanced (>= 0.1.0)` |

## Topics

A subscriber receives the last value at once, then every change. `null` means there is no data
now; a widget answers it with `ctx.available(false)`. The `nowplaying` and `calls` values are
described in the guide under "Data topics".

### `guidance`

The value of the guidance service, unchanged (see [Guidance service](#guidance-service)).

### `vehicle`

One flat object with a key for every named channel of the vehicle service, always all of them:

```js
{ rpm: 2140, speed: 42.5, gear: "3", yaw: -4.2, lateral: 0.08, coolant: 88, brake: false,
  engine: "running", headlights: "low", /* ... */ }
```

A value is present only while its quality is `ok`; otherwise it is `null` (not received yet,
stale, or not mapped yet). The object is pushed when a value changes, at most 10 times a second.
While the connection to the service is lost every value is `null`.

`vehicle` makes the service read every source, the GPS receiver included. A widget that needs a
few values uses a narrow topic, whose value has only these keys:

| Topic | Keys |
|---|---|
| `vehicle.revs` | `rpm`, `speed`, `gear`, `coolant`, `intake`, `fuel.rate` |
| `vehicle.pedals` | `throttle`, `brake.pressure`, `gear`, `steer`, `steer.est` |
| `vehicle.gmeter` | `lateral`, `longitudinal` |

## Vehicle service

`ws://127.0.0.1:7361`. Messages are JSON text frames. Protocol version 1.

### Hello

The server sends a hello when a client connects:

```json
{"t":"hello","v":1,"now":123456,"utc":1700000000000,
 "channels":[{"id":"rpm","unit":"rpm","ttl":1000},{"id":"brake","unit":"bool","ttl":null},
             {"id":"raw.bus.*"},{"id":"raw.cvd.*"}]}
```

- `v`: the protocol version. A change that breaks clients raises it.
- `now`: the service clock, milliseconds since the service started. It is not wall time and
  starts again from about 0 when the service restarts.
- `utc`: the wall clock in milliseconds, when it is set.
- `channels`: every channel with its unit and `ttl`, the milliseconds after which a value counts
  as stale (`null`: the channel is sent on change and never goes stale). The two `raw.` entries
  stand for groups of channels.

### Subscribe

The client sends the channels it wants and a rate in Hz:

```json
{"sub":["pos.lat","pos.lon","pos.heading","pos.source"],"hz":10}
```

- `sub`: a list of channel ids, `"*"` for all, or a prefix ending in `*` (`"pos.*"`).
- `hz`: 0 to 50. 0 sends every change at once.
- A new `sub` replaces the previous one. A subscription lasts as long as the connection.

Subscribe only to what you use: the service reads only the sources the subscribed channels need,
and `"*"` wakes the GPS receiver too.

### Data

```json
{"t":"data","now":123500,"ch":{"rpm":[2140,"ok",123480],"coolant":[null,"stale",120000],
 "ignition":[null,"none",null]},"unknown":["typo"]}
```

- The first data frame after a `sub` is a snapshot of every subscribed channel. Later frames
  carry only the channels that changed: keep a map and merge each frame into it.
- Each channel is `[value, quality, time]`, the time being the service clock of the last update.
- Quality:
  - `ok`: a mapped value, fresh.
  - `stale`: the value expired or its source was lost; the value is `null`.
  - `raw`: a value as received, with no claim about its unit or meaning.
  - `none`: nothing received since the service started.
- `unknown`: subscribed ids that name no channel, sent once per subscription.

### Reconnecting

When the connection drops (the service restarted or was updated), reconnect with a back-off,
read the new hello and send the `sub` again. Do not compare `now` or channel times across
connections: the clock may have started again.

### Channels

| Channel | Unit | Stale after |
|---|---|---|
| `rpm` | rpm | 1 s |
| `speed` | km/h | 1 s |
| `gear` | `1` to `6`, `R` or `N` (neutral or between gears) | on change |
| `yaw` | deg/s, positive turning left | 1 s |
| `lateral` | g, positive in a left turn | 1 s |
| `longitudinal` | g, positive when speeding up | 1 s |
| `throttle` | accelerator pedal, % (sent while the engine runs) | on change |
| `brake.pressure` | brake pressure, MPa above the released pedal; sensor counts of 0.032768 MPa before `cmu-re-vehicled` 0.3.0 | 1 s |
| `wheelspin` | %, driven wheels against the free-rolling ones (from 5 km/h; known models only) | 1 s |
| `sideslip` | deg, positive with the nose left of the path (from 20 km/h, else 0) | 1 s |
| `slide` | boolean | 1 s |
| `steer` | deg at the steering wheel, positive left; only on cars that send it; scale unverified | on change |
| `steer.est` | deg at the steering wheel, positive left; estimated (from 5 km/h, then held) | on change |
| `odometer` | km, as the instrument cluster shows | on change |
| `distance` | m driven since the service started (0.2 m steps) | on change |
| `fuel.rate` | ml/s of fuel, averaged over 5 s; provisional scale (about 25 % uncertain) | 3 s |
| `car.model` | model name such as `MX-5 (ND)`, or `unknown` | on change |
| `coolant`, `ambient`, `intake` | °C (`intake`: intake air) | 10 s |
| `brake`, `parkbrake`, `reverse` | boolean | on change |
| `engine` | `off`, `cranking` or `running` | on change |
| `headlights` | `off`, `parking`, `low` or `high` | 10 s |
| `wiper.front` | 0 or 1, front wiper running | on change |
| `lights.high`, `lights.fog.front`, `lights.fog.rear`, `lights.parking` | 0 or 1; unverified | on change |
| `ac.compressor`, `oil.warning` | 0 or 1; unverified | on change |
| `ac.pressure` | sensor counts, no unit; unverified | on change |
| `battery.soc` | as the car reports (seen only 0 and 1); unverified | on change |
| `rcta.left`, `rcta.right` | 0 or 1, rear cross traffic warning on that side; unverified | on change |
| `gps.lat`, `gps.lon` | degrees | 3 s |
| `gps.alt` | m | 3 s |
| `gps.heading`, `gps.speed`, `gps.hdop`, `gps.vdop`, `gps.fix`, `gps.utc` | as the receiver reports | 3 s |
| `ignition`, `transmission` | as the car reports | on change |
| `pos.lat`, `pos.lon` | degrees, 10 per second | 1 s |
| `pos.heading` | degrees, compass (0 = north, clockwise) | 1 s |
| `pos.source` | 1 = satellite fix, 2 = calculated (no fix for 6 s) | 1 s |

`ignition`, `transmission` and the `gps.*` channels come with quality `raw` for now.

`pos.*` is the position to use for maps. The receiver gives one fix per second; `pos.*` fills
the gaps at 10 per second from wheel speed and yaw rate and moves back to each new fix. Without a
fix (a tunnel) it keeps going with `pos.source` 2; the error grows with the distance driven. It
has no value before the first fix or while `speed` or `yaw` has none.

`raw.bus.<Member>` and `raw.cvd.<Field>` carry every bus signal argument and every vehicle data
field as received. They are for exploration: their names, number and values can change between
firmware and package versions, so do not build features on them.

## Guidance service

`ws://127.0.0.1:7360`. Messages are JSON text frames.

On connect the server sends the current value, then one frame per change. Frames from the client
are read and ignored; there is no subscription. The value is `null` when nothing guides, else:

```js
{
  maneuver: 3,              // HUD maneuver code, never 0
  distance: 300,            // in `unit`; one decimal place at most (1.4)
  unit: "m",                // m | km | mi | yd | ft | "" (no distance)
  street: "Main St",        // "" when unknown, at most 40 characters
  speedLimit: 50,           // null when none
  speedUnit: "km/h",        // km/h | mph | "" (no limit)
  lanes: [                  // left to right, [] when none; angles: 0 straight, 45 slight,
    { ways: [0, 90],        //   90 turn, 135 sharp, negative = left
      take: 90,             // the direction to take in this lane, null = any of `ways`
      rec: true }           // the lane is recommended
  ],
  source: "nng"             // nng: the stock navigation's signal; hud: calls to the HUD service
}
```

The value is read from two places: the head-up display calls any navigation makes (the stock
navigation, and Android Auto and CarPlay with the HUD packages) and the guidance signal the stock
navigation broadcasts. The source updated last wins. There is no arrival time: neither source
carries one.

After the last client leaves, the service keeps its value for 10 seconds, so a widget that comes
back quickly gets it at once. After that it clears the value and a new client starts from `null`.
Some parts (the street, the lanes) are sent only when they change, so a client that connects
after that waits for the next change. When the connection drops, reconnect with a back-off.
