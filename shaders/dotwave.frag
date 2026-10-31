#version 440
// The dot-wave ring: an EQ of dots growing inward from the edges of the window Hex will type into.
// Each column of dots along the edge has its own height from a smooth repeating wave that travels
// around the border and rises with the microphone level; the top dot of a column shrinks and fades
// with the fractional height, so the wave reads as slopes rather than blocks. The dot look follows
// Hex's own "Dot scope" HUD (anomalyco/hex src/rune_hud.wgsl): dot radius 0.25 + 0.17 * power^0.6
// of the pitch, a soft halo, premultiplied output (colour inputs arrive premultiplied).
//
// Coordinates are logical px across the overlay. `win` is the window's rect inside the overlay.
// `inset` > 0.5 grows the bars inward (always, now); otherwise outward.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    float time;    // seconds
    float level;   // 0..1, smoothed microphone peak
    float fade;    // 0..1, fade in/out
    float mode;    // 0 = live EQ, 1 = transcribing pulse
    float pitch;   // dot spacing in physical px
    float radius;  // window corner radius, logical px
    float inset;   // 1 = bars grow inward from the window edges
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

// Distance travelled along the window border (clockwise from the top-left corner) to the edge
// point nearest `q`, in logical px.
float along(vec2 q) {
    vec2 l = q - win.xy;
    float w = win.z, h = win.w;
    float dl = l.x, dr = w - l.x, dt = l.y, db = h - l.y;
    float m = min(min(dl, dr), min(dt, db));
    if (m == dt) return l.x;
    if (m == dr) return w + l.y;
    if (m == db) return w + h + (w - l.x);
    return 2.0 * w + h + (h - l.y);
}

// Repeating EQ shape at border position s (logical px): 0..1, smooth along the border so neighbouring
// columns of dots form slopes rather than steps.
float eq(float s, float pl) {
    float a = 0.5 + 0.5 * sin(TAU * (s / (26.0 * pl) - time * 0.55));
    float c = 0.5 + 0.5 * sin(TAU * (s / (11.0 * pl) + time * 0.9));
    return clamp(0.7 * a + 0.3 * c, 0.0, 1.0);
}

void main() {
    vec2 p = qt_TexCoord0 * size;
    float pl = pitch / max(dpr, 0.5);           // pitch in logical px

    // Nearest dot on an even grid.
    vec2 c = (floor(p / pl) + 0.5) * pl;

    // How far the dot sits in from the window edge.
    vec2 centre = win.xy + win.zw * 0.5;
    float d = roundedBox(c - centre, win.zw * 0.5, radius);
    if (inset > 0.5) d = -d;
    if (d < 0.0) { fragColor = vec4(0.0); return; }

    // Each column of dots has its own height (in dots, fractional) from the wave at its position.
    float shape = eq(along(c), pl);

    float lv = smoothstep(0.1, 0.6, level);           // ignore room noise
    float rows;                                        // column height in dots
    float power;
    if (mode < 0.5) {
        rows = 0.8 + 1.0 * shape + lv * 2.2 * shape;
        power = 0.3 + 0.7 * (0.35 * shape + 0.65 * lv * shape);
    } else {
        float pulse = 0.5 + 0.5 * sin(time * 6.0);
        rows = 1.0 + 1.2 * pulse * (0.5 + 0.5 * shape);
        power = 0.3 + 0.25 * pulse;
    }
    float k = floor(d / pl);                           // which dot in the column, 0 = at the edge
    if (k >= ceil(rows)) { fragColor = vec4(0.0); return; }
    float partial = clamp(rows - k, 0.0, 1.0);         // the top dot shrinks and fades with the slope

    // Colour by height: each bar fades from nearly transparent at the window edge to solid at its
    // tip, and taller bars (the peaks) are stronger than short ones.
    float tip = clamp((k + 1.0) / max(rows, 1.0), 0.0, 1.0); // 1 at the tip of the column
    float strength = clamp(0.3 + 0.7 * (rows - 1.0) / 2.6, 0.0, 1.0);
    power = clamp(power * (0.55 + 0.45 * tip), 0.0, 1.0);
    float tint = clamp(pow(tip, 1.2) * (0.35 + 0.65 * strength) * 1.15, 0.0, 1.0);
    float opacity = mix(0.15, 1.0, pow(tip, 1.4)) * mix(0.5, 1.0, strength);

    float r = pl * (0.25 + 0.17 * pow(power, 0.6)) * mix(0.45, 1.0, partial);
    float dist = length(p - c);
    float aa = 0.75 / max(dpr, 0.5);
    float dotCov = 1.0 - smoothstep(r - aa, r + aa, dist);
    float halo = 0.13 * power * power * (1.0 - smoothstep(0.0, 2.0 * r, dist));

    // Colour properties arrive premultiplied, so scale the whole colour once.
    vec4 col = mix(idle, accent, tint);
    fragColor = col * (clamp((dotCov + halo) * opacity * partial, 0.0, 1.0) * fade * qt_Opacity);
}
