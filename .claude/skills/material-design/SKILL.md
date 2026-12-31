---
name: material-design
description: Design or review an interface with Google's Material Design 3, including its springs, state layers, colour roles, breakpoints and transition patterns. Use for Android or Material apps, for motion tokens on the web, and for "what does Material say about" a component. Not for apps already committed to another system.
---

# Material Design 3

A working summary of https://m3.material.io in our words, read on 2026-12-30. The site draws its pages with JavaScript, so open them in a browser, not with a plain download. Page addresses look like `/styles/motion/overview/specs` and `/components/snackbar/guidelines`. Check the live page before quoting a number.

## Steps

1. Say whether the product **is** a Material app or is only **borrowing** a method. When borrowing, take the reasoning (state layers, roles, transition patterns) and keep the product's own look.
2. Pick the motion scheme: *expressive* overshoots a little and suits hero moments. *Standard* settles without bounce and suits tools.
3. Assign colour by role, never by value. Each container colour is paired with its own "on" colour.
4. Lay out by window width, not by device.
5. Give every interactive part its states, then check contrast and reduced motion.

## Motion

Material now uses springs in two kinds. **Spatial** springs move, resize or turn things and may overshoot. **Effects** springs change colour and opacity and never do. Each comes in fast (switches, buttons), default (sheets, rails) and slow (full screen).

On the web, use a real spring where a gesture can interrupt it. Elsewhere these curves stand in:

| Spring | Standard | Expressive |
|---|---|---|
| Fast spatial | `cubic-bezier(.27,1.06,.18,1)` 350 ms | `cubic-bezier(.42,1.67,.21,.9)` 350 ms |
| Default spatial | same curve, 500 ms | `cubic-bezier(.38,1.21,.22,1)` 500 ms |
| Slow spatial | same curve, 750 ms | `cubic-bezier(.39,1.29,.35,.98)` 650 ms |
| Fast effects | `cubic-bezier(.31,.94,.34,1)` 150 ms | same |
| Default effects | `cubic-bezier(.34,.8,.34,1)` 200 ms | same |
| Slow effects | `cubic-bezier(.34,.88,.34,1)` 300 ms | same |

Rules worth keeping in any system:

- **Leaving is quicker than arriving.** About 200 ms out against 400 to 500 ms in.
- **Bigger distance, longer time**, so speed feels constant.
- **One direction at a time.** Group what moves. Keep at most one hero element across the change.
- **Fade out, then fade in.** Two half-transparent layers look like a mistake.
- **No bounce on everyday transitions.**
- **Reduced motion** means short fades, no parallax and no shape morphing.

| Going from | Use |
|---|---|
| A card to its detail | Container transform |
| A list to the next level | Forward and backward slide |
| One peer to the next (tabs, covers) | Lateral slide, all together, no fade |
| One main section to another | Fade out, then in |
| Nothing to a panel | Enter and exit |
| Waiting to loaded | Skeleton that keeps the layout still |

## States

A state layer is a sheet of the content's own colour over the control: hover 8%, focus 10%, pressed 10%, dragged 16%. One at a time. Disabled content sits at 38%, takes no other state, and is exempt from contrast rules. Keyboard focus also needs a ring.

## Layout

| Name | Width | Panes |
|---|---|---|
| Compact | under 600 | 1 |
| Medium | 600 to 839 | 1, or 2 if sparse |
| Expanded | 840 to 1199 | 2 |
| Large | 1200 to 1599 | 2 |
| Extra large | 1600 and up | up to 3 |

At each step ask what to reveal, divide, resize, move or swap. More room isn't permission to make everything bigger.

## Components people get wrong

- **Snackbar.** One at a time, one action at most, no icons. On the web a message that disappears by itself has to be repeated near what caused it, or stay until it's dealt with.
- **Carousel.** Snap to items, keep the big one readable, and offer the same items in a plain vertical list.
- **Bottom sheet.** Starts at half height or less. Closes by swipe, by tapping outside and by a visible control.
- **Clustered buttons.** Each one needs 3:1 against the background so they can be told apart.

## Don't

Mix Material's look with another platform's by halves, use expressive bounce on errors or money, or copy Google's product icons or logos.
