// Particle density of the whole wall, small and blurred: the "pressure" for the repulsion
// in sim.wgsl (read there one frame later, like the feedback TOP in TouchDesigner).
//
// Port of /project1/particle_field/density_src (Particle_Web_Final: the web + over_particles2,
// the material particles over the words, added, at 192 x 80) + density_blur (filter size 4).
// Done in one pass: every texel adds up
// a 9 x 9 neighbourhood of texels with gaussian weights, each read from the full-size
// renders. The renders are only read at those points, but 81 spread-out reads per texel of
// 400 000 particles still average out to a smooth density.
//
// wall / reveal / words = the three layers of this frame
// uv = position in the density texture (0..1, same orientation as the renders)
// Output: density in .r (TouchDesigner reads the red channel).
fn density(
	wall: texture_2d<f32>,
	wallSampler: sampler,
	reveal: texture_2d<f32>,
	revealSampler: sampler,
	words: texture_2d<f32>,
	wordsSampler: sampler,
	uv: vec2f
) -> vec4f {
	let cell = 1.0 / vec2f(192.0, 80.0);
	var sum = 0.0;
	var wsum = 0.0;
	for (var y = -4; y <= 4; y++) {
		for (var x = -4; x <= 4; x++) {
			let o = vec2f(f32(x), f32(y));
			let w = exp(-dot(o, o) / (2.0 * 1.33 * 1.33));   // filter size 4 ~ 3 sigma
			let q = uv + o * cell;
			// the material over the words, added to the web (density_src)
			let rv = textureSampleLevel(reveal, revealSampler, q, 0.0);
			let r = textureSampleLevel(wall, wallSampler, q, 0.0).r
			      + rv.r + textureSampleLevel(words, wordsSampler, q, 0.0).r * (1.0 - rv.a);
			sum += r * w;
			wsum += w;
		}
	}
	return vec4f(sum / wsum, 0.0, 0.0, 1.0);
}
