// Innovation names as clean text, gliding through the web.
// Port of /project1/particle_field/glsl_words (Particle_Web_Final). words.js decides where
// every word is (it travels along a slow curve from one edge of the wall to another, or sits
// above its material); this shader only draws them: the word's slice of concept_lib, rotated
// to the text angle and bent along its path, so it reads as moving inside the web.
// No particles: the web is never disturbed by the words.
//
// concepts = concept_lib: one slice per concept id, text coverage in .r, v up
// grade    = glsl_grade: the web's colour, so the words take on a little of the colour
//            around them instead of standing out as pure white
// hands    = per-frame hand data (network.js): row 5 = uWA (x, y, angle, bend),
//            row 6 = uWB (alpha, concept id, length (m), own name), one column per word
// uv       = screen position 0..1 (v down)
// view     = (camera x, camera y, wall width, wall height) in meters
// look     = (text height (m) = slice height, opacity of drifting words,
//             opacity of a material's own name, web tint 0..1)
// Output: premultiplied colour, transparent background.
fn words(
	concepts: texture_2d_array<f32>,
	conceptsSampler: sampler,
	grade: texture_2d<f32>,
	gradeSampler: sampler,
	hands: texture_2d<f32>,
	uv: vec2f,
	view: vec4f,
	look: vec4f
) -> vec4f {
	// every textureSample before any branch: WGSL only allows it in uniform control flow
	let web = textureSample(grade, gradeSampler, uv).rgb;
	let p = view.xy + (vec2f(uv.x, 1.0 - uv.y) - 0.5) * view.zw;
	let ts = vec2f(textureDimensions(concepts, 0));
	let asp = ts.x / ts.y;
	let h = look.x;
	let wl = max(dot(web, vec3f(0.299, 0.587, 0.114)), 1e-3);
	let tint = clamp(web / wl * 0.85, vec3f(0.0), vec3f(1.2));   // the hue of the web here, at text brightness
	var acc = vec4f(0.0);
	for (var i = 0; i < MAX_WORDS; i++) {
		let A = textureLoad(hands, vec2i(i, 5), 0);
		let B = textureLoad(hands, vec2i(i, 6), 0);
		if (B.x <= 0.002) {
			continue;
		}
		let d = p - A.xy;
		let c = cos(A.z);
		let s = sin(A.z);
		var l = vec2f(c * d.x + s * d.y, -s * d.x + c * d.y);
		l.y -= A.w * l.x * l.x;                     // the line follows its path
		let tuv = vec2f(0.5 + l.x / (h * asp), 0.5 + l.y / h);
		if (any(tuv < vec2f(0.0)) || any(tuv > vec2f(1.0))) {
			continue;
		}
		// slightly soft letters (4 taps): they sit in the web instead of on top of it
		let px = vec2f(0.6) / ts;
		let layer = i32(B.y + 0.5);
		let a = 0.25 * (textureSampleLevel(concepts, conceptsSampler, tuv + vec2f(px.x, px.y), layer, 0.0).r
		              + textureSampleLevel(concepts, conceptsSampler, tuv + vec2f(-px.x, px.y), layer, 0.0).r
		              + textureSampleLevel(concepts, conceptsSampler, tuv + vec2f(px.x, -px.y), layer, 0.0).r
		              + textureSampleLevel(concepts, conceptsSampler, tuv + vec2f(-px.x, -px.y), layer, 0.0).r);
		let own = B.w > 0.5;
		let al = a * B.x * select(look.y, look.z, own);
		let col = mix(vec3f(0.95, 0.94, 0.92), tint, look.w * select(1.0, 0.5, own));
		acc = vec4f(col * al + acc.rgb * (1.0 - al), al + acc.a * (1.0 - al));
	}
	return acc;
}

const MAX_WORDS = 6;   // word slots (words.js MAX_WORDS)
