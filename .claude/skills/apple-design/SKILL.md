---
name: apple-design
description: Design or review an interface against Apple's Human Interface Guidelines, on Apple platforms or for a web app that should feel that considered. Use for iPhone, iPad, Mac, Watch, TV or Vision design, for "make it feel like Apple", or to look up what the guidelines say about a component, motion, type, colour, sheets, haptics or audio.
---

# Apple design

A working summary of Apple's Human Interface Guidelines, in our words. The guidelines change, so read the live page before relying on a number or settling an argument:

    python3 -I scripts/hig.py --list motion      # find a page
    python3 -I scripts/hig.py motion sheets      # read one or more

The script only reads developer.apple.com. If that host is blocked, ask for access and mark the answer as from this summary. Cite the page you used: `https://developer.apple.com/design/human-interface-guidelines/<slug>`.

## The eight principles, as questions

| Principle | Ask of the design |
|---|---|
| Purpose | What matters most to this person, and is it the easiest thing here to do? |
| Agency | Can they explore freely, and get back from any mistake? |
| Responsibility | Is it plain what this does, with their data too? |
| Familiarity | Does it build on things they already know, and behave the same everywhere? |
| Flexibility | Does it hold up for other bodies, inputs, sizes and settings? |
| Simplicity | Would anything be missed if it went? |
| Craft | Would you show someone the corner cases? |
| Delight | Which feeling, at which moment? Not decoration. |

## Steps

1. Name the platform, the input and how the person holds or sits at it.
2. Read the live pages for the pattern and each component involved. Two to five is usual.
3. Design with the standard component first. A custom one needs a reason and every state, pressed included.
4. Check the numbers below, then light, dark, increased contrast, the largest text size and reduced motion.
5. Report each departure from the guidelines with its reason. A departure on purpose is fine. An unnoticed one isn't.

## Numbers to check

| | Default | Smallest |
|---|---|---|
| Text, iPhone and iPad | 17 pt | 11 pt |
| Text, Mac | 13 pt | 10 pt |
| Text, Watch | 16 pt | 12 pt |
| Text, TV | 29 pt | 23 pt |
| Control, iPhone and iPad | 44 by 44 pt | 28 by 28 pt |
| Control, Mac | 28 by 28 pt | 20 by 20 pt |
| Contrast, text up to 17 pt | 4.5:1 | |
| Contrast, 18 pt and up, or bold | 3:1 | |

On the web, treat 44 px as the target for touch, whatever the minimum says.

## Rules that get broken most

**Motion.** It has to explain something. Keep feedback short, follow the finger, let people interrupt it, and don't animate what happens constantly. Never let motion be the only carrier of a message. With reduced motion on, tighten springs, avoid depth changes and swap slides for fades.

**Buttons.** Make one action prominent through style, not size. A destructive action never gets the prominent style, even when it's the likely choice. Show progress inside the button when the result takes a moment.

**Switches.** A switch belongs in a list row with its label. Elsewhere, use a button that shows two states.

**Sheets and modals.** Only when the task needs separating from what's behind it. Keep it short, give it a title, show an obvious way out, protect unsaved work, and don't stack one on another.

**Colour.** One meaning per colour. Never colour alone. Name colours by job, so they can change with appearance.

**Dark mode.** Follow the system. Dark colours aren't inverted light ones. Dim images with white backgrounds.

**Type.** Few typefaces, no thin weights at small sizes, and hierarchy that survives larger text. Let the layout change before the text gets cut off.

**Launch and onboarding.** Open straight into something useful, in the state they left it. Teach by doing. Ask for permission when the reason is obvious.

**Sound and haptics.** Pair them with something visible, keep them consistent in meaning, and make them optional. Respect the mute switch and other apps' audio.

**Words.** Say what happens. Errors say what to do next. Empty screens offer the first step.

**Brand.** The content outranks the logo. Express the brand through voice, accent colour and care.

## Don't

- Copy Apple's icons, product images, or text into a product. The guidelines and design resources have their own licence terms. SF Symbols and the SF fonts are licensed for Apple platforms, so a website falls back to the system font stack and an open icon set.
- Put the Apple logo or "designed by Apple" anywhere, or claim compliance. Say "checked against the guidelines on <date>".
- Force an iPhone pattern onto Android or a desktop browser where people expect something else.
