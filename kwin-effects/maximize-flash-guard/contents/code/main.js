"use strict";
/*
    Растягивание без мерцания (Maximize Flash Guard), a KWin effect for Plasma 6.

    SPDX-FileCopyrightText: 2012 Martin Gräßlin <mgraesslin@kde.org>
    SPDX-FileCopyrightText: 2026 Viktor
    SPDX-License-Identifier: GPL-2.0-or-later

    1. Stretch animation, based on the stock "maximize" effect of KWin.
       The first frame of a restore is made a little smaller, so that the
       scaled-up window and its shadow stay on their own monitor on the sides
       where a neighbouring monitor is.
    2. Guard. Firefox draws its page into a separate layer that can lag
       behind the window, so for a frame the page sticks out onto the
       neighbouring monitor. For 0.6 s after a maximize or restore request,
       a window that sticks out of its monitor is clipped to it.

    Use it instead of the stock Stretch effect, not together with it.
    Set DEBUG to true to write what happens to the journal (prefix MFF).
*/
const DEBUG = false;
const GUARD_MS = 600, CLIP_MS = 300, UNKNOWN_SHADOW = 64, MAX_SHADOW = 80;
const LEFT = 1, TOP = 2, RIGHT = 4, BOTTOM = 8;

const log = message => {
    if (DEBUG) {
        console.warn("MFF " + message);
    }
};
const rect = r => Math.round(r.x) + "," + Math.round(r.y) + " " + Math.round(r.width) + "x" + Math.round(r.height);
const copyRect = r => ({ x: r.x, y: r.y, width: r.width, height: r.height });
const edges = r => ({ left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height });
const unite = (a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
const grow = (a, m) => ({ left: a.left - m.left, top: a.top - m.top,
    right: a.right + m.right, bottom: a.bottom + m.bottom });
const cap = v => Math.min(MAX_SHADOW, Math.max(0, v));
const shadowOf = (f, e) => ({ left: cap(f.x - e.x), top: cap(f.y - e.y),
    right: cap(e.x + e.width - f.x - f.width), bottom: cap(e.y + e.height - f.y - f.height) });

// Every monitor has a Plasma desktop window, so monitors are found through windows.
function neighbours(s) {
    const found = {};
    for (const w of effects.stackingOrder) {
        if (w.screen) {
            found[w.screen.name] = edges(w.screen.geometry);
        }
    }
    const n = { left: false, top: false, right: false, bottom: false };
    for (const o of Object.values(found)) {
        if (o.left == s.left && o.top == s.top && o.right == s.right && o.bottom == s.bottom) {
            continue;
        }
        const overlapX = o.left < s.right && o.right > s.left;
        const overlapY = o.top < s.bottom && o.bottom > s.top;
        n.right = n.right || (overlapY && Math.abs(o.left - s.right) <= 1);
        n.left = n.left || (overlapY && Math.abs(o.right - s.left) <= 1);
        n.bottom = n.bottom || (overlapX && Math.abs(o.top - s.bottom) <= 1);
        n.top = n.top || (overlapX && Math.abs(o.bottom - s.top) <= 1);
    }
    return n;
}

// Shrink the first frame of a restore so the window, scaled up together with
// its shadow, does not reach a neighbouring monitor.
function fitStart(start, size, sh, s, n) {
    let l = start.x, r = start.x + start.width, t = start.y, b = start.y + start.height;
    for (let i = 0; i < 3; i++) {
        const fx = (r - l) / size.width, fy = (b - t) / size.height;
        if (n.right) { r = Math.min(r, s.right - sh.right * fx); }
        if (n.left) { l = Math.max(l, s.left + sh.left * fx); }
        if (n.bottom) { b = Math.min(b, s.bottom - sh.bottom * fy); }
        if (n.top) { t = Math.max(t, s.top + sh.top * fy); }
    }
    return { x: l, y: t, width: r - l, height: b - t };
}

class MaximizeFlashGuard {
    constructor() {
        effect.configChanged.connect(() => this.loadConfig());
        effect.animationEnded.connect(w => w.setData(Effect.WindowForceBlurRole, null));
        effects.windowAdded.connect(w => this.manage(w));
        for (const w of effects.stackingOrder) {
            this.manage(w);
        }
        this.loadConfig();
        log("loaded");
    }

    loadConfig() {
        this.duration = animationTime(250);
    }

    manage(window) {
        window.windowMaximizedStateAboutToChange.connect((w, h, v) => {
            this.request(w, h || v);
            this.stretchAboutToChange(w);
        });
        window.windowMaximizedStateChanged.connect((w, h, v) => {
            this.stretch(w, h && v);
            this.check(w, "maximized");
        });
        window.windowFrameGeometryChanged.connect((w, old) => {
            this.stretchFrameChanged(w, old);
            this.check(w, "frame");
        });
        window.windowExpandedGeometryChanged.connect(w => this.check(w, "layers"));
        window.windowStartUserMovedResized.connect(w => this.stop(w, "user move"));
    }

    // ---- Stretch animation ----

    stretchAboutToChange(w) {
        if (!w.visible) {
            return;
        }
        w.oldGeometry = copyRect(w.geometry);
        if (w.maximizeAnimation1) {
            cancel(w.maximizeAnimation1);
            delete w.maximizeAnimation1;
        }
        if (!(w.maximizeAnimation2 && retarget(w.maximizeAnimation2, 1.0, this.duration))) {
            w.maximizeAnimation2 = animate({ window: w, duration: this.duration, animations: [
                { type: Effect.CrossFadePrevious, to: 1.0, from: 0.0, curve: QEasingCurve.OutCubic }] });
        }
    }

    stretch(w, maximized) {
        if (!w.visible || !w.oldGeometry) {
            return;
        }
        w.setData(Effect.WindowForceBlurRole, true);
        const ng = w.geometry;
        let og = w.oldGeometry;
        if (!maximized && w.screen) {
            // Restoring: keep the scaled-up window and its shadow on this monitor.
            const s = edges(w.screen.geometry);
            og = fitStart(og, ng, w.mffRestoreShadow || shadowOf(ng, w.expandedGeometry), s, neighbours(s));
        }
        w.maximizeAnimation1 = animate({ window: w, duration: this.duration, animations: [{
            type: Effect.Size, curve: QEasingCurve.OutCubic,
            to: { value1: ng.width, value2: ng.height },
            from: { value1: og.width, value2: og.height },
        }, {
            type: Effect.Translation, curve: QEasingCurve.OutCubic,
            to: { value1: 0, value2: 0 },
            from: { value1: og.x - ng.x - (ng.width / 2 - og.width / 2),
                    value2: og.y - ng.y - (ng.height / 2 - og.height / 2) },
        }] });
        // All animations end on the same frame, so WindowForceBlurRole is not removed too early.
        retarget(w.maximizeAnimation2, 1.0, this.duration);
    }

    stretchFrameChanged(w, old) {
        // Cancel the animation if the window got resized halfway through it.
        if (!w.maximizeAnimation1
            || (w.geometry.width == old.width && w.geometry.height == old.height)
            || (w.oldGeometry.width == old.width && w.oldGeometry.height == old.height)) {
            return;
        }
        cancel(w.maximizeAnimation1);
        delete w.maximizeAnimation1;
        if (w.maximizeAnimation2) {
            cancel(w.maximizeAnimation2);
            delete w.maximizeAnimation2;
        }
    }

    // ---- Guard ----

    request(w, maximize) {
        if (!w.screen || w.move || w.resize) {
            return;
        }
        const s = edges(w.screen.geometry), f = w.geometry, e = w.expandedGeometry;
        let allowed;
        if (maximize) {
            // Remember where the window comes back to, shadow included.
            w.mffRestorePlace = edges(e);
            w.mffRestoreShadow = shadowOf(f, e);
            allowed = grow(s, w.mffRestoreShadow);
        } else if (w.mffRestorePlace) {
            allowed = unite(s, w.mffRestorePlace);
        } else {
            allowed = grow(s, { left: UNKNOWN_SHADOW, top: UNKNOWN_SHADOW,
                right: UNKNOWN_SHADOW, bottom: UNKNOWN_SHADOW });
        }
        // Whatever the window covers right now is already on screen, so it is fine.
        w.mffAllowed = unite(allowed, edges(e));
        w.mffScreen = s;
        w.mffSince = Date.now();
        this.check(w, maximize ? "request maximize" : "request restore");
    }

    stop(w, reason) {
        if (w.mffSince) {
            this.release(w, reason);
            delete w.mffSince;
        }
    }

    check(w, reason) {
        if (!w.mffSince) {
            return;
        }
        if (w.move || w.resize) {
            this.stop(w, "user move");
            return;
        }
        const elapsed = Date.now() - w.mffSince;
        if (elapsed > GUARD_MS) {
            this.stop(w, "guard over");
            return;
        }
        const e = w.expandedGeometry, a = w.mffAllowed;
        const outside = e.x < a.left - 1 || e.y < a.top - 1
            || e.x + e.width > a.right + 1 || e.y + e.height > a.bottom + 1;
        log("+" + elapsed + "ms " + w.windowClass + " " + reason + " frame="
            + rect(w.geometry) + " layers=" + rect(e) + (outside ? " OUTSIDE" : ""));
        if (outside) {
            this.restrict(w);
        } else {
            this.release(w, "inside");
        }
    }

    // Clip the window to its own monitor, or hide it if that is not possible.
    restrict(w) {
        const e = w.expandedGeometry, s = w.mffScreen;
        const cutLeft = e.x < s.left - 0.5, cutRight = e.x + e.width > s.right + 0.5;
        const cutTop = e.y < s.top - 0.5, cutBottom = e.y + e.height > s.bottom + 0.5;
        const l = Math.max(e.x, s.left), r = Math.min(e.x + e.width, s.right);
        const t = Math.max(e.y, s.top), b = Math.min(e.y + e.height, s.bottom);
        if (w.mffEffect) {
            cancel(w.mffEffect);
        } else {
            w.mffEffectAt = Date.now();
        }
        if ((cutLeft && cutRight) || (cutTop && cutBottom) || r <= l || b <= t) {
            w.mffEffect = animate({ window: w, duration: CLIP_MS,
                animations: [{ type: Effect.Opacity, from: 0.0, to: 0.0 }] });
            log("HIDE " + w.windowClass);
            return;
        }
        const anchor = (cutLeft ? RIGHT : LEFT) | (cutTop ? BOTTOM : TOP);
        const ratio = { value1: (r - l) / e.width, value2: (b - t) / e.height };
        w.mffEffect = animate({ window: w, duration: CLIP_MS, animations: [{ type: Effect.Clip,
            from: ratio, to: ratio, sourceAnchor: anchor, targetAnchor: anchor }] });
        log("CLIP " + w.windowClass + " to " + rect({ x: l, y: t, width: r - l, height: b - t }));
    }

    release(w, reason) {
        if (w.mffEffect) {
            cancel(w.mffEffect);
            delete w.mffEffect;
            log("FREE " + w.windowClass + " after " + (Date.now() - w.mffEffectAt) + "ms (" + reason + ")");
        }
    }
}

new MaximizeFlashGuard();
