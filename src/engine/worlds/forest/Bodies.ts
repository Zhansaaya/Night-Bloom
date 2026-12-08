/** Motion code for the forest sprite systems (runs on the GPU). */


export const STATIC_BODY = /* glsl */ `
  wp = crownSway(aA);
  size = aB.x;
  rot = aB.y + 0.12 * sin(uTime * 0.55 + aB.z * 20.0);
  flip = 0.6 + 0.4 * sin(aB.z * 37.0);
  alpha = aB.w * (0.78 + 0.22 * sin(uTime * (0.35 + aB.z * 0.6) + aB.z * 40.0));
`

export const SPARKLE_BODY = /* glsl */ `
  wp = crownSway(aA);
  size = aB.x;
  rot = uTime * 0.2 + aB.z * 6.0;
  float tw = 0.5 + 0.5 * sin(uTime * (0.6 + aB.z * 1.4) + aB.z * 50.0);
  alpha = aB.w * (0.2 + 0.8 * tw * tw);
`

export const HALO_BODY = /* glsl */ `
  wp = aA;
  size = aB.x;
  alpha = aB.w * (0.85 + 0.15 * sin(uTime * 0.25 + aB.z * 6.0));
`

// star pollen: drifts down slowly, sways, spins a little, twinkles and fades
export const POLLEN_BODY = /* glsl */ `
  float life = aB.y;
  float age = mod(uTime + aB.x * life, life);
  float t01 = age / life;
  vec3 off = vec3(sin(age * 0.7 + aB.x * 30.0) * aB.w, -aB.z * age, cos(age * 0.55 + aB.x * 17.0) * aB.w);
  off.xz -= vec2(sin(aB.x * 30.0), cos(aB.x * 17.0)) * aB.w;
  off += aC.xyz * (0.15 + age * 0.12) * aC.w;
  wp = crownSway(aA) + off;
  size = 0.05 + 0.05 * fract(aB.x * 13.0);
  rot = age * 0.6 + aB.x * 10.0;
  float tw = 0.5 + 0.5 * sin(uTime * (1.2 + fract(aB.x * 7.0) * 2.0) + aB.x * 50.0);
  alpha = smoothstep(0.0, 0.05, t01) * (1.0 - smoothstep(0.5, 1.0, t01)) * (0.35 + 0.65 * tw * tw) * 1.5;
`

// falling flowers: each one tumbles around its own axis and circles on its way down
export const FLOWER_FALL_BODY = /* glsl */ `
  float life = aB.y;
  float age = mod(uTime + aB.x * life, life);
  float t01 = age / life;
  float ang = age * aC.x + aB.x * 20.0;
  float spread = smoothstep(0.0, 4.0, age);
  vec3 off = vec3((cos(ang) - cos(aB.x * 20.0)) * aB.w * spread, -aB.z * age, (sin(ang) - sin(aB.x * 20.0)) * aB.w * spread);
  wp = crownSway(aA) + off;
  size = aC.w;
  rot = age * aC.y + aB.x * 8.0;
  float f = cos(age * aC.z + aB.x * 9.0);
  flip = sign(f) * max(abs(f), 0.18);
  alpha = smoothstep(0.0, 0.03, t01) * (1.0 - smoothstep(0.72, 1.0, t01));
`

// sakura petals: carried away by a soft wind that slowly changes direction
export const PETAL_BODY = /* glsl */ `
  float life = aB.y;
  float age = mod(uTime + aB.x * life, life);
  float t01 = age / life;
  float wa = 0.4 + 0.7 * sin(uTime * 0.017) + (fract(aB.x * 7.3) - 0.5) * 1.6;
  vec3 wind = vec3(cos(wa), 0.0, sin(wa)) * aB.w;
  vec3 fl = vec3(sin(age * 0.9 + aB.x * 30.0), 0.5 * sin(age * 1.3 + aB.x * 11.0), cos(age * 0.7 + aB.x * 20.0)) * aC.x;
  fl -= vec3(sin(aB.x * 30.0), 0.5 * sin(aB.x * 11.0), cos(aB.x * 20.0)) * aC.x;
  wp = crownSway(aA) + wind * age + vec3(0.0, -aB.z * age, 0.0) + fl;
  size = aC.w;
  rot = age * aC.y + aB.x * 6.0;
  float f = cos(age * aC.z + aB.x * 5.0);
  flip = sign(f) * max(abs(f), 0.2);
  alpha = smoothstep(0.0, 0.04, t01) * (1.0 - smoothstep(0.6, 1.0, t01));
`

// petals around the viewer when close to the sakura
export const NEAR_PETAL_BODY = /* glsl */ `
  float wa = 0.4 + 0.7 * sin(uTime * 0.017);
  vec3 p = aA + vec3(cos(wa), 0.0, sin(wa)) * aB.z * uTime + vec3(0.0, -aB.y * uTime, 0.0);
  p += vec3(sin(uTime * 0.9 + aB.x * 30.0), 0.5 * sin(uTime * 1.3 + aB.x * 11.0), cos(uTime * 0.7 + aB.x * 20.0)) * aB.w;
  wp = wrapAround(p, uCamPos, vec3(28.0));
  float d = length(wp - uCamPos);
  size = aC.z;
  rot = uTime * aC.x + aB.x * 6.0;
  float f = cos(uTime * aC.y + aB.x * 5.0);
  flip = sign(f) * max(abs(f), 0.2);
  alpha = smoothstep(0.6, 2.2, d) * (1.0 - smoothstep(8.0, 13.5, d)) * uNear;
`

// small glowing orbs that sink slowly and pulse (blue / emerald trees)
export const ORB_BODY = /* glsl */ `
  float life = aB.y;
  float age = mod(uTime + aB.x * life, life);
  float t01 = age / life;
  vec3 off = vec3(sin(age * 0.5 + aB.x * 20.0) - sin(aB.x * 20.0), 0.0, cos(age * 0.4 + aB.x * 13.0) - cos(aB.x * 13.0)) * aB.w;
  off.y = -aB.z * age;
  wp = crownSway(aA) + off;
  size = 0.05 + 0.045 * fract(aB.x * 9.0);
  float pulse = 0.6 + 0.4 * sin(uTime * (0.8 + fract(aB.x * 5.0)) + aB.x * 30.0);
  alpha = smoothstep(0.0, 0.06, t01) * (1.0 - smoothstep(0.6, 1.0, t01)) * pulse * 1.3;
`

// twinkling motes of light that hover and drift (violet trees)
export const DUST_BODY = /* glsl */ `
  float life = aB.y;
  float age = mod(uTime + aB.x * life, life);
  float t01 = age / life;
  vec3 off = vec3(sin(age * 0.23 + aB.x * 20.0) - sin(aB.x * 20.0), 0.0, cos(age * 0.19 + aB.x * 11.0) - cos(aB.x * 11.0)) * aB.w * 2.5;
  off.y = -aB.z * age * 0.45 + 0.4 * (sin(age * 0.4 + aB.x * 7.0) - sin(aB.x * 7.0));
  wp = crownSway(aA) + off;
  size = 0.045 + 0.05 * fract(aB.x * 17.0);
  rot = age * 0.9 + aB.x * 4.0;
  float tw = 0.5 + 0.5 * sin(uTime * (2.0 + 3.0 * fract(aB.x * 3.0)) + aB.x * 60.0);
  tw = tw * tw * tw * tw;
  alpha = smoothstep(0.0, 0.05, t01) * (1.0 - smoothstep(0.6, 1.0, t01)) * (0.15 + 0.85 * tw) * 1.7;
`
