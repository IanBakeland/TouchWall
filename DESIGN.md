# Design

How TouchWall looks and behaves: the public wall, the operator screens, and how a touch on
a real wall becomes a visual response. The particle image itself is unchanged from
ThreeToTouchDesigner, whose DESIGN.md documents the shader-level detail (forms, folds,
filaments, motion timings, TouchDesigner mapping). The TouchDesigner project
`AW_materiaalmuur.9.toe` stays the reference for the look.

## 1. Design direction

An **ambient showcase for building materials** on a 7 × 3 m wall. From a distance it is a
calm, abstract image of light; when you touch it, the material under your hand gathers
into one sharp product.

- **The wall itself is the interface.** No screen to tap, no buttons: a hand on the wall
  is the only gesture. The LiDAR makes the whole surface touch-sensitive.
- **The hand reveals.** Touch turns the soft mixed image into one product; letting go gives
  it back to the flow.
- **Calm, never busy.** Everything fades and drifts; nothing flashes, pops or cuts. A touch
  builds up over about a second, and the wall forgives jitter in the sensor.
- **Material first.** The only colours come from the 213 product photos.
- **Two audiences, two interfaces.** Visitors see only the particles, the QR join panel and
  the phone zone tags. The operator gets a separate, clearly technical layer that is
  never shown during normal operation.

## 2. The particle image

A black wall, 6 m wide in the simulation (its height follows the screen), filled by
400 000 particles:

- **Forms** (5): large gaussian clouds, each showing one product photo mapped across it,
  drifting, breathing and tilting slowly. Every 20 s each form dissolves into another
  photo.
- **Edge dust and ambient currents**: particles stream from the forms' edges and a faint web
  drifts across the whole wall.
- **Depth and folds**: forms have volume and 3D turbulence. A fabric-like fold texture is
  lit from the top left.
- **Sprites**: each particle is a tiny lit sphere, 2.4 px at 1280 px wide.
- **Grade**: vibrance, a soft S-curve, slight warmth.

The simulation's 6 m width does not need to match the real wall: touches arrive as 0..1 of
the image, so they always land at the right spot. `Wall Width` in the panel (**H**) can be
set to the physical width (e.g. 7) if forms should have their real size in metres; they then
look smaller relative to the image.

## 3. Colour system

| Role | Value | Where |
|---|---|---|
| Background | `#000000` | wall, setup screens |
| Content | the product photos (25 A@W categories) | `public/photos/` |
| Accent | `#0072B6` Belgium blue (Pantone 300) | zone numbers, join panel bar, phone selection; operator: current target, current stage, touch rings, calibrated area, debug panel bar |
| Text | `#FFFFFF` titles, `#8C8C8C` labels (`--muted`) | overlay, operator screens |
| Operator status | `#3FAE6A` ok, `#E0523A` problem / outside, `#5C5C5C` not yet | checklist, verify counts, rings outside the image |
| Panels | black at 72–78 % with a 3 px accent bar | join panel (left bar), debug panel (right bar) |

The accent stays a detail on the public wall. On the operator screens it marks "this is
active / this is the calibrated area". Red is only used on operator screens, never on the
public wall.

**Colour pipeline** (unchanged, see ThreeToTouchDesigner DESIGN.md §4): raw JPEG values in, raw
values out, no sRGB conversion, no tone mapping.

## 4. Material categories

25 Architect@Work subcategories (for example *Ceilings*, *Decorative panels*, *Façade and
exterior cladding*, *Fixed lighting*, *Soft flooring*, *Wall coverings*), 213 photos in
`public/photos/`, listed in `photos.csv` (id, file, group, exhibitor, title) and `groups.csv`
(group id, name, first photo, count). Photos are sorted by group, so a category is a range of
photo ids; the shader relies on that. Add photos by editing the files; no code change
(max 25 groups).

## 5. Typography

All interface text uses **Helvetica** (`'Helvetica Neue', Helvetica, Arial`):

- Public overlay (join panel, zone tags): bold uppercase titles, light running text, wide
  letter spacing for small labels; size `clamp(11px, 0.85vw, 22px)` so it reads on a laptop
  and on a 7 m wall.
- Operator screens: the same family on canvas, sized from the image width (1.2 %, 12–28 px):
  a small bold uppercase header ("TOUCHWALL · OPERATOR" and the four stages), large
  centred instructions, muted key hints at the bottom.
- Debug panel: monospace (`ui-monospace, Menlo`), 12 px, aligned columns.

## 6. Information on the wall

There are no separate "information cards". Material information appears in two places,
both from ThreeToTouchDesigner:

- **Zone tags** on the wall: "ZONE 03" (blue), the category in bold uppercase and, when a
  product is chosen, "PRODUCT · EXHIBITOR". They sit just above their zone and fade with it.
- **On the phone**: the A@W visitor site (AAW_QR_Site, its own DESIGN.md), which the QR code
  opens. It confirms each pick with a toast "On the wall in zone 03", using the same two-digit
  zone numbers as the tags. Without internet the QR code opens `phone.html` instead: a grid
  of category cards (first photo under a dark gradient; selected = blue) and a product list
  with thumbnail, title and exhibitor.

The **join panel** (bottom left) shows the A@W mark, "The material network", the QR code and
"n / 6 zones in use". It appears only while a phone server is reachable; **U** hides tags
and panel.

## 7. Interaction feedback

A LiDAR touch is handled exactly like the mouse in TouchDesigner, so it has the same
feel:

| Moment | What the visitor sees | Why |
|---|---|---|
| Hand lands | After ~0.1 s (two lidar revolutions) the touch counts; the formation builds over 1.2 s (`attack`) | Confirmation rejects stray reflections; the fade hides the delay |
| Hand rests | The material under it gathers into 2–4 lobes of one product, sharp, with filaments streaming in and a loose cloud around | the shader's touch formation |
| Hand moves | The formation follows with a 0.25 s soft delay (`followLag`) | Smooths sensor jitter (±4 mm) without feeling slow |
| Fast swipe | The formation trails behind and catches up | The tracker keeps the touch up to 8 m/s |
| Hand briefly hidden (another hand in front) | Nothing changes for 0.2 s | Dropout hold in the tracker |
| Hand lifts | The formation dissolves over 2.5 s (`release`) | |
| Several people | One formation each, up to 8; a new touch takes the weakest slot, so a newcomer always gets a response | TD slot logic |
| Leaning on the wall | Nothing | Blobs wider than 35 cm are ignored |
| Touch outside the projected image | Nothing | The calibrated zone filters it |
| Sensor unplugged | Formations dissolve normally; the wall keeps flowing | All touches are released on loss |

## 8. Operator interface

One 2D canvas over the wall (`src/ops/`), black and opaque during setup, transparent in
debug mode, faded out (1.2 s) in live mode. Each screen has the same frame: header with the
four stages at the top centre (current one in blue), instructions in the middle, a scan
view near the bottom, and key hints at the bottom.

- **Setup**: a checklist: LiDAR bridge, Sensor (port · Hz · points), Empty wall, Calibration,
  Particles. Each value is green when OK, red with a plain-language problem, grey while
  waiting.
- **Calibrate**: four crosshair targets 10 % in from the image corners, numbered 1–4
  clockwise from the top left. The current one is blue, with a thick ring that fills while the
  hand is held. Captured ones are white with a dot; the rest are grey. The instruction names
  the corner ("Hold a flat hand on target 2 (top right) until the ring is full"); errors appear
  in red below it.
- **Verify**: the image border (blue) and a 10 % grid; a blue ring with `#id x, y` under
  every live touch (grey while held); a green count of touches on the image, red when one
  is outside.
- **Scan view** (all operator screens): the wall from the front as the lidar sees it: the
  lidar (white square), 1 m grid, learnt background (grey dots), new points (white), touches
  (blue ring inside the image, red outside), ignored blobs (grey ring, "ignored: too wide"),
  and the calibrated area (blue outline).
- **Debug (D)**: on top of the live particles: rings under touches, a small scan view top
  right, and a monospace panel bottom right with stage, LiDAR status, sensor, wall learning,
  corners, every touch (coordinates, points, width, held/outside), fps, particle count and
  the keys.
- **Offline dot**: in live mode, when the LiDAR has been unavailable for 5 s, a small
  pulsing blue dot appears bottom right. A passing operator notices it; visitors see a dot.

## 9. Public-facing interface

In live mode visitors see only the particle wall, the QR join panel and the phone zone
tags. No cursor feedback, no touch rings, no status text, no error messages: if the
LiDAR fails, the wall keeps flowing as an ambient image until it is back. Error text
(`#message`) appears only for problems that stop the wall itself (no WebGPU, GPU reset).

## 10. Motion

All motion goes through the shader's damped spring or eased fades, on `time` rather than the
frame count. TouchWall adds two motions of its own: the operator canvas fading into the
wall (1.2 s ease-out, off under `prefers-reduced-motion`) and the offline dot pulsing every
2 s (also off under reduced motion). Calibration rings fill linearly with hold time, so
the operator can see how long to hold.

## 11. Accessibility

- The canvas has `role="img"` and a description that mentions touching the wall; the status
  line is a live region; zone tags are `aria-live`.
- No flashing: the fastest public change is a fade of about a second.
- The whole wall is the touch target; any spot, any hand size, several people at once.
- Operator screens rely on colour *and* shape and text (filled dot = done, ring progress,
  "OUTSIDE" in words, checklist values in words).
- Limit: the wall image has no non-visual equivalent; touching needs reach up to the
  calibrated area (consider the lower part of the wall for wheelchair users when placing the
  image).
