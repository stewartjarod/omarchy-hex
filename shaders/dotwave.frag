#version 440
// The dot-wave ring: Braille-grid dots in a band around the window Hex will type into, lit by a
// crest that travels around the edge and swells with the microphone level. The look follows Hex's
// own "Dot scope" HUD (anomalyco/hex src/rune_hud.wgsl): dot radius 0.25 + 0.17 * power^0.6 of the
// pitch, a soft halo, premultiplied output.
//
// Coordinates are logical px across the overlay. `win` is the window's rect inside the overlay;
// `inset` > 0.5 draws the band inside that rect instead (fullscreen windows).

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float time;    // seconds
    float level;   // 0..1, smoothed microphone peak
    float fade;    // 0..1, fade in/out
    float mode;    // 0 = live wave, 1 = transcribing pulse
    float pitch;   // dot spacing in physical px
    float radius;  // window corner radius, logical px
    float inset;   // 1 = band inside win
    float dpr;     // device pixel ratio
    vec2 size;     // overlay size, logical px
    vec4 win;      // window rect inside the overlay: x, y, w, h
    vec4 accent;   // lit dot colour
    vec4 idle;     // resting dot colour
};

const float TAU = 6.2831853;

float roundedBox(vec2 p, vec2 halfSize, float r) {
    vec2 q = abs(p) - halfSize + r;
    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
    vec2 p = qt_TexCoord0 * size;
    float pl = pitch / max(dpr, 0.5);           // pitch in logical px

    // Nearest dot on a Braille lattice: cells of 2 x 4 dots, one empty pitch between cells.
    vec2 period = vec2(3.0, 5.0) * pl;
    vec2 cell = floor(p / period);
    vec2 local = p - cell * period;
    vec2 slot = clamp(floor(local / pl), vec2(0.0), vec2(1.0, 3.0));
    vec2 c = cell * period + (slot + 0.5) * pl;

    // Distance of the dot from the window edge, positive into the band.
    vec2 centre = win.xy + win.zw * 0.5;
    float d = roundedBox(c - centre, win.zw * 0.5, radius);
    if (inset > 0.5) d = -d;

    float depth = (3.0 + 3.0 * level) * pl * 1.6;
    float band = step(0.35 * pl, d) * (1.0 - smoothstep(depth - 2.0 * pl, depth, d));
    if (band <= 0.0) { fragColor = vec4(0.0); return; }

    // Position around the window, 0..1, and the travelling crest.
    float t = atan(c.y - centre.y, c.x - centre.x) / TAU + 0.5;
    float crest = pow(0.5 + 0.5 * cos(TAU * (t - time / 1.5)), 6.0)
                + 0.35 * pow(0.5 + 0.5 * cos(TAU * (2.0 * t + time / 2.3)), 8.0);
    float power;
    if (mode < 0.5) {
        power = clamp(0.12 + 0.08 * sin(time * 2.0 + t * 40.0) + level * crest * 1.6, 0.0, 1.0);
    } else {
        power = 0.25 + 0.2 * (0.5 + 0.5 * sin(time * 6.0));
    }
    // Dots further out only light up with the crest.
    power *= 1.0 - 0.6 * clamp(d / depth, 0.0, 1.0);

    float r = pl * (0.25 + 0.17 * pow(power, 0.6));
    float dist = length(p - c);
    float aa = 0.75 / max(dpr, 0.5);
    float dotCov = 1.0 - smoothstep(r - aa, r + aa, dist);
    float halo = 0.13 * power * power * (1.0 - smoothstep(0.0, 2.0 * r, dist));

    vec4 col = mix(idle, accent, power);
    float a = clamp((dotCov + halo) * col.a * band, 0.0, 1.0) * fade * qt_Opacity;
    fragColor = vec4(col.rgb * a, a);
}
