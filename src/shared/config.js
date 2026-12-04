// Every tunable value of the wall, in one place.
// Defaults are copied from the live TouchDesigner project (AW_materiaalmuur.9.toe):
// the custom parameters on /project1/particle_field (page "Field") and
// /project1/touch_input (page "Touch") and /project1/filter_zones (page "Zones").
// The TouchDesigner name is in the comment.
//
// This file is imported by the wall, the phone page and the Node server (vite.config.js),
// so it must stay plain data: no browser APIs.

export const field = {
	numPoints: 400000,     // Numpoints      number of particles (change = page reload)
	wallSizeX: 6.0,        // Wallsizex      wall width (m)
	wallSizeY: 2.5,        // Wallsizey      wall height (m)
	seed: 4,               // Seed

	blobs: 5,              // Blobs          number of forms
	blobFraction: 0.93,    // Blobfraction   particles in forms
	blobSizeMin: 0.95,     // Blobsizex      form radius min (m)
	blobSizeMax: 1.4,      // Blobsizey      form radius max (m)
	warp: 0.7,             // Warp           organic warp
	edgeDust: 0.8,         // Edgedust
	webAlpha: 0.1,         // Webalpha       web brightness
	pointSize: 2.4,        // Pointsize      point size (px at 1280 px wide)

	flowSpeed: 1.0,        // Flowspeed
	drift: 0.45,           // Drift          form drift (m)
	shimmer: 0.3,          // Shimmer
	turbulence: 0.8,       // Turbulence     3D turbulence
	depth: 0.15,           // Depth          depth range (m)
	depthFog: 0.1,         // Depthfog       depth fade
	shading: 0.7,          // Shading        surface light & shadow
	cameraSway: 0.0,       // Camerasway     camera parallax (deg)
	imageCycle: 20,        // Imagecycle     image cycle (s)

	response: 1.0,         // Response       response speed of the spring
	damping: 1.0,          // Damping
	orbit: 0.0,            // Orbit          orbit around hand
	freeFraction: 0.4,     // Freefraction   free particles around hand

	filaments: 40,         // Filaments      filaments per hand
	streamAmount: 0.03,    // Streamamount   share of particles in filaments
	streamSpeed: 0.35,     // Streamspeed    filament flow speed
	filamentGlow: 0.4,     // Filamentglow   filament glow
	edgeFray: 0.7,         // Edgefray       how loosely a chosen product's edge frays out

	vibrance: 0.6,         // Vibrance
	contrast: 0.25,        // Contrast
	warmth: 0.04,          // Warmth
	exposure: 0.1,         // Exposure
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
	inviteAfter: 15,       // (web only)     seconds without a touch before the dot hand shows (invite.js)
	inviteScale: 1.5,      // (web only)     size of the dot hand, 1 = as in the virtual demo (0.6 m wide)
	inviteStrength: 0.3,   // (web only)     strength of the invite's own touch: the particles gather a little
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

// Phone filters: every phone gets its own zone on the wall (/project1/filter_zones).
export const zones = {
	radius: 0.9,           // Zoneradius     zone radius (m)
	fade: 2.5,             // Zonefade       seconds for a zone to fade in / out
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
