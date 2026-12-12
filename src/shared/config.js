// Every tunable value of the wall, in one place.
// Defaults are copied from the designer's TouchDesigner project (Particle_Web_Final):
// the custom parameters on /project1/particle_field (pages "Field", "Reveal", "Connect",
// "Innovation", "Physics"), /project1/touch_input (page "Touch") and /project1/filter_zones
// (page "Zones").
// The TouchDesigner name is in the comment.
//
// This file is imported by the wall, the LED portal, the phone page and the phone server
// (server/hub.js, in Node and in the Cloudflare Worker), so it must stay plain data: no browser APIs.

export const field = {
	numPoints: 400000,     // Numpoints      number of particles (change = page reload)
	wallSizeX: 6.0,        // Wallsizex      wall width (m)
	wallSizeY: 2.5,        // Wallsizey      wall height (m)
	seed: 4,               // Seed

	blobs: 6,              // Blobs          number of forms
	blobFraction: 0.88,    // Blobfraction   particles in forms
	blobSizeMin: 1.2,      // Blobsizex      form radius min (m)
	blobSizeMax: 1.7,      // Blobsizey      form radius max (m)
	warp: 0.7,             // Warp           organic warp
	edgeDust: 0.8,         // Edgedust
	webAlpha: 0.26,        // Webalpha       web brightness
	pointSize: 3.8,        // Pointsize      point size (px at 1280 px wide)

	flowSpeed: 1.0,        // Flowspeed
	drift: 0.45,           // Drift          form drift (m)
	shimmer: 0.3,          // Shimmer
	turbulence: 0.8,       // Turbulence     3D turbulence
	depth: 0.15,           // Depth          depth range (m)
	depthFog: 0.1,         // Depthfog       depth fade
	shading: 0.7,          // Shading        surface light & shadow
	cameraSway: 0.0,       // Camerasway     camera parallax (deg)
	imageCycle: 12,        // Imagecycle     image cycle (s)

	response: 1.0,         // Response       response speed of the spring
	damping: 0.65,         // Damping
	orbit: 0.0,            // Orbit          orbit around hand
	freeFraction: 0.4,     // Freefraction   free particles around hand

	filaments: 40,         // Filaments      filaments per hand
	streamAmount: 0,       // Streamamount   share of particles in filaments (TD: off, the
	                       //                material reveal builds the material instead)
	streamSpeed: 0.35,     // Streamspeed    filament flow speed
	filamentGlow: 0.4,     // Filamentglow   filament glow
	edgeFray: 0.7,         // Edgefray       how loosely a chosen product's edge frays out

	vibrance: 0.8,         // Vibrance
	contrast: 0.25,        // Contrast
	warmth: 0.04,          // Warmth
	exposure: 0.1,         // Exposure
	bloom: 0.35,           // Bloom          glow around bright particles (bloom_level opacity)
	photoBackground: 0.35, // (not in TD)    brightness of a photo's background next to its product
	                       //                (cut-out), so white products show; 1 = as in TD
	photoContrast: 1,      // (not in TD)    stretch every photo's product tones to the full
	                       //                range, 0 = as is, 1 = full (change = page reload)
};

// Physics on top of the spring (page "Physics"). Each particle system uses its own share,
// as the uPhys expressions on its glsl_sim POP do (see update() in particles.js and reveal.js).
export const physics = {
	flow: 0.25,            // Physflow       fluid flow: curl noise bends every path
	repulsion: 0.3,        // Physrepulsion  particles push out of crowded spots (web only)
	wake: 1.0,             // Physwake       a moving hand drags particles along
};

// Material Reveal (page "Reveal"): at every hand the material of that spot is built from
// its own particles (geo_reveal), with the cut-out photo as the mould.
export const reveal = {
	on: true,              // Revealon       material reveal on/off
	points: 480000,        // Revealpoints   particles, shared by all hands (change = reload)
	size: 1.7,             // Revealsize     shape size (m)
	hands: 4,              // (not in TD)    materials at the same time (max 8; change = reload)
	lift: 0.3,             // Reveallift     lift above the hand (part of the size)
	relief: 0.06,          // Revealrelief   relief depth (m)
	tremble: 0.002,        // Revealtremble  trembling (m)
	pointSize: 1.9,        // Revealpointsize
	formTime: 2,           // Revealformtime formation time (s); TD 5, faster on request (DESIGN.md §12)
	travel: 1,             // Revealtravel   travel time of one particle (s); TD 1.8
	reach: 2.2,            // Revealreach    reach into the web (m)
	release: 4.5,          // Revealrelease  release time (s)
	tapHold: 7,            // (not in TD)    one touch is enough: the material stays this long
	                       // after the hand left (s), then flows back; 0 = only while touched
	gap: 1,                // (not in TD)    a touch closer than this (x size) to another touch's material forms
	                       // none, so materials and their names never overlap ...
	takeOver: 2,           // (not in TD)    ... unless that one has less than this many seconds left (s)
	tilt: 20,              // (not in TD)    a phone's product tilts with the phone, at most this far (degrees)
	organic: 0.1,          // Revealorganic  organic movement
	density: 0.05,         // Revealdensity  density variation
	hidden: 0.06,          // Revealhidden   share of particles that now and then spell the name
	hiddenRhythm: 16,      // Revealhiddenrhythm  seconds between hidden names
	backing: 0.6,          // Revealbacking  darkening of the web behind the material
	volume: 0.9,           // Revealvolume   volume shading from the depth maps (0..1.5)
	volumeDepth: 0.25,     // Revealvolumedepth  volume depth (m)
};

// Two-person Connection (page "Connect"): two hands that each hold a material and are
// closer than `distance` grow a flowing bridge of web particles between them.
export const connect = {
	on: true,              // Connecton
	grow: 3.5,             // Connectgrow    grow time (s)
	fade: 3,               // Connectfade    dissolve time (s)
	distance: 7,           // Connectdistance  connect distance (m)
};

// Innovation Network (page "Innovation"): innovation names glide through the web as clean
// text (glsl_words): a few drift across the wall, the related ones enter when a material is
// held, and a material's own name fades in just above it.
export const concepts = {
	on: true,              // Concepton
	textHeight: 0.24,      // Concepttextheight  text height (m)
	speed: 0.15,           // Conceptspeed       speed of a drifting word (m/s)
	opacity: 0.55,         // Conceptopacity     opacity of the drifting words
	ownOpacity: 0.85,      // Conceptownopacity  opacity of a material's own name
	tint: 0.45,            // Concepttint        how much of the web's colour the words take
	ambientGap: 9,         // Conceptambientgap  a new drifting word every ... (s)
	halo: 0.3,             // Namehalo           the image darkens softly behind the words
};

export const touch = {
	radius: 0.45,          // Radius         formation radius (m)
	attack: 1.2,           // Attack         seconds to fade a touch in
	release: 2.5,          // Release        seconds to fade a touch out
	followLag: 0.25,       // Followlag      seconds the formation trails the hand
	useLidar: true,        // (web only)     touches from the LiDAR (src/lidar/)
	useMouse: false,       // Usemouse       mouse / finger on the canvas: development only, the
	                       //                LiDAR is the input of the installation (?input=mouse)
	testTouch: false,      // Testtouch      a fixed touch for testing
	testPosX: 0.3,         // Testposx       (m)
	testPosY: -0.2,        // Testposy       (m)
	matchDist: 0.8,        // MATCH_DIST in script_touches_callbacks (m)
	inviteNear: 150,       // (web only)     near = the ESP32 distance sensor reads closer than this (cm)
	inviteHold: 5,         // (web only)     seconds the web stays open for someone who arrives (invite.js)
	inviteX: 0.5,          // (web only)     where the sensor hangs and the web opens: 0 = left, 1 = right
	inviteRadius: 0.75,    // (web only)     radius of the opening (m)
	inviteText: 'touch & explore', // (web only) the instruction inside it, read at start
};

export const view = {
	// 'fill': the wall fills the whole window; its width stays wallSizeX and its height
	//         follows the window's aspect ratio (wallSizeY is ignored).
	// 'wall': exactly wallSizeX x wallSizeY like TouchDesigner, with black bars.
	// The URL can override it: ?fit=wall
	fit: 'fill',
	fov: 40,               // cam_wall fov: horizontal, degrees (TouchDesigner default)
	renderWidth: 1280,     // render_wall width in TouchDesigner; point sizes are relative to it
	maxPixelRatio: 2,      // cap for Retina screens
};

// The LED portal page (portal.html): the box tunnel of aaw-virtual-demo (its js/config.js
// portalW, portalH, portalDepth, portalFrame, portalMouth, portalLine). Its two LED walls show
// the wall image: 2 x depth by height is exactly the 6 x 2.5 m wall (wallSizeX x wallSizeY),
// the left half on the left wall, the right half on the right wall. Not touchable.
export const portal = {
	width: 3,              // inside width (m)
	height: 2.5,           // inside height = LED wall height (m)
	depth: 3,              // length of the tunnel = LED wall width (m)
	frame: 0.12,           // Matrix frame around the walls and the roof (m)
	mouth: [0.9, 0.5, 0.2],// the black front at each end: reaches this far beside and above, this thick (m)
	line: 0.035,           // white light line round each opening and across the floor (m)
	seed: 11,              // portalSeed in the virtual demo: other forms than the touch wall
	// Phone picks on the portal: three fit on each 3 m LED wall, and none reaches round the back
	// corner where the walls meet (the wall's ZONE_SLOTS put two right on it). Same slot order and
	// rows as ZONE_SLOTS, so AAW_QR_Site's portal place names fit (copied in its WALL_PLACES, wall-link.ts):
	// left middle, right middle, left back, right front, left front, right back. x < 0 = left wall,
	// its front at x = -3; x > 0 = right wall, its front at x = 3. Middle high, front and back low,
	// so neighbouring names never sit at the same height.
	slots: [[-1.5, 0.4], [1.5, 0.4], [-0.55, -0.4], [2.45, -0.4], [-2.45, -0.4], [0.55, -0.4]],
	materialSize: 0.8,     // reveal.size on the portal (m; the wall: 1.7)
	hands: 6,              // reveal.hands on the portal (the wall: 4): one material per phone place
	zoneRadius: 0.5,       // zones.radius on the portal: the web gathers in a smaller circle
	zoneDrift: 0.1,        // zones.drift on the portal: neighbours and the corner stay clear
	textHeight: 0.14,      // concepts.textHeight on the portal (m; the wall: 0.24): neighbours' names
	                       // do not run into each other
	imageWidth: 1280,      // pixels across the wall image, times the pixel ratio (max 2)
};

// Phone filters: every phone gets its own zone on the wall (/project1/filter_zones).
export const zones = {
	radius: 0.9,           // Zoneradius     zone radius (m)
	fade: 2.5,             // Zonefade       seconds for a zone to fade in / out
	productEnergy: 0,      // (not in TD)    energy wave of a product pick, 0..1 (1 = TD's burst;
	                       // 0 = calm, like a touch)
	productHold: 0,        // (not in TD)    a product picked on a phone stays this long, then
	                       // flows back like a hand letting go (s, 0 = as long as the phone keeps
	                       // its product page open; leaving the page clears it)
	drift: 0.25,           // (from TD's zones script) a zone drifts this far across its slot centre, half
	                       // that up and down (m)
	timeout: 90,           // Timeout        a phone that stays quiet this long loses its zone (s)
	pingInterval: 30,      // the phone page pings every 30 s while a filter is chosen
	                       // (TD: 15 s; 30 s halves the requests on the free Cloudflare plan
	                       // and still allows two missed pings before the timeout)
	testGroup: -1,         // Testgroup      test phone: subcategory index, -1 = off
	testSlot: 2,           // Testslot       test phone: zone slot 0..5
};

export const MAX_TOUCHES = 8; // must match MAX_TOUCHES in shaders/particles.wgsl
export const MAX_ZONES = 6;   // must match MAX_ZONES in shaders/particles.wgsl

// Where a zone sits on the wall (m), per slot: ordered so new zones spread out.
// Copied from SLOTS in filter_zones/zones.
export const ZONE_SLOTS = [[-1.8, 0.3], [1.7, -0.25], [-0.1, 0.35], [2.6, 0.3], [-2.6, -0.35], [0.7, -0.4]];

// What visitors call each slot: where it sits across the 6 m image, left to right in fifths
// (x / wallSizeX). Visitors never see slot numbers (they meant nothing to them in user tests);
// the phone says "left", the wall's tag says what they picked. AAW_QR_Site keeps a translated
// copy (src/state/wall-link.ts): change both together.
export const ZONE_PLACES = ['left', 'right', 'centre', 'far right', 'far left', 'centre right'];
