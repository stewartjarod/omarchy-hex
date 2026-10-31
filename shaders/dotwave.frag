#version 440
// The dot-wave ring: an EQ of Braille dots growing inward from the edges of the window Hex will type
// into. Each Braille cell along the edge is one bar; bar heights, in whole dots, follow a repeating
// wave that travels around the border, and rise with the microphone level. The dot look follows
// Hex's own "Dot scope" HUD (anomalyco/hex src/rune_hud.wgsl): dot radius 0.25 + 0.17 * power^0.6
// of the pitch, a soft halo, premultiplied output.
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

// Repeating EQ shape for the bar at border position s: 0..1.
float eq(float s, float cellLen) {
    float b = floor(s / cellLen);                    // bar index along the border
    float a = 0.5 + 0.5 * sin(TAU * (b / 14.0 - time * 0.55));
    float c = 0.5 + 0.5 * sin(TAU * (b / 5.0 + time * 0.9));
    return clamp(0.7 * a + 0.3 * c, 0.0, 1.0);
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
    vec2 cellCentre = cell * period + vec2(1.0, 2.0) * pl;

    // How far the dot sits in from the window edge.
    vec2 centre = win.xy + win.zw * 0.5;
    float d = roundedBox(c - centre, win.zw * 0.5, radius);
    if (inset > 0.5) d = -d;
    if (d < 0.0) { fragColor = vec4(0.0); return; }

    // The bar this dot belongs to: one per Braille cell along the border.
    float s = along(cellCentre);
    float onSide = (min(cellCentre.x - win.x, win.x + win.z - cellCentre.x)
                    < min(cellCentre.y - win.y, win.y + win.w - cellCentre.y)) ? 1.0 : 0.0;
    float cellLen = mix(period.x, period.y, onSide);  // cells run 3 pitches along top/bottom, 5 down the sides
    float shape = eq(s, cellLen);

    float lv = smoothstep(0.1, 0.6, level);           // ignore room noise
    float rows;                                        // bar height in dots
    float power;
    if (mode < 0.5) {
        rows = 1.0 + floor(0.9 * shape + lv * 3.4 * shape + 0.5 * lv);
        power = 0.3 + 0.7 * (0.35 * shape + 0.65 * lv * shape);
    } else {
        float pulse = 0.5 + 0.5 * sin(time * 6.0);
        rows = 1.0 + floor(1.5 * pulse * (0.5 + 0.5 * shape) + 0.5);
        power = 0.3 + 0.25 * pulse;
    }
    float k = floor(d / pl);                           // which dot in the bar, 0 = at the edge
    if (k >= rows) { fragColor = vec4(0.0); return; }
    // Colour by height: each bar fades from nearly transparent at the window edge to solid at its
    // tip, and taller bars (the peaks) are stronger than short ones.
    float tip = (k + 1.0) / rows;                       // 1 at the tip of the bar
    float strength = clamp(0.3 + 0.7 * (rows - 1.0) / 4.0, 0.0, 1.0);
    power = clamp(power * (0.55 + 0.45 * tip), 0.0, 1.0);
    float tint = clamp(pow(tip, 1.2) * (0.35 + 0.65 * strength) * 1.15, 0.0, 1.0);
    float opacity = mix(0.15, 1.0, pow(tip, 1.4)) * mix(0.5, 1.0, strength);

    float r = pl * (0.25 + 0.17 * pow(power, 0.6));
    float dist = length(p - c);
    float aa = 0.75 / max(dpr, 0.5);
    float dotCov = 1.0 - smoothstep(r - aa, r + aa, dist);
    float halo = 0.13 * power * power * (1.0 - smoothstep(0.0, 2.0 * r, dist));

    vec4 col = mix(idle, accent, tint);
    float a = clamp((dotCov + halo) * col.a * opacity, 0.0, 1.0) * fade * qt_Opacity;
    fragColor = vec4(col.rgb * a, a);
}
