---
name: blueprint-ui
description: Build or design dense, desktop-first tools with Palantir's Blueprint React toolkit, or borrow its conventions for data-heavy screens. Use for admin consoles, tables, trees, omnibars, hotkeys, multi-select filters, operator and analyst tools, or when a project imports @blueprintjs. Not for consumer or phone-first apps.
---

# Blueprint

A working summary of https://blueprintjs.com/docs/ in our words, read on 2026-12-30 at version 6 of `@blueprintjs/core`. The code is open source under Apache 2.0. Check the version in the project's manifest first, because class prefixes change between majors (`bp5-`, `bp6-`).

## When it fits

Blueprint is made for complex, information-dense desktop software. Choose it when people sit with the tool all day, compare many rows and drive with a keyboard. Choose something else when the main device is a phone or the screen is mostly pictures.

## Steps

1. Look for an existing component before drawing one. Packages: `core` (over 40 components), `icons`, `datetime`, `select` (Select, Suggest, MultiSelect, Omnibar), `table`.
2. Load the stylesheets in order: normalize, `core`, `icons`, then any other package used.
3. Wrap the app in `BlueprintProvider` so overlays, portals and hotkeys share one root.
4. Turn on `FocusStyleManager.onlyShowFocusOnTabs()` so the focus ring shows for keyboard users and stays out of the way of the mouse.
5. Space everything in steps of `$pt-spacing` (4 px). The old 10 px grid variable is deprecated.
6. Style through props, intents and variables. Overriding internal class names breaks on upgrade.

## Conventions worth borrowing anywhere

- **Grey frame, colour for meaning.** The structure is grey. Colour appears only as an *intent*: blue for the main action, green for success, orange for caution, red for danger. If everything has an intent, nothing does.
- **Chart colours are a separate set.** Don't use them on controls: they don't promise contrast. Sequential for low to high, diverging for two ends, qualitative for unrelated kinds.
- **Three button weights.** Solid for the one main action, outlined for the next, minimal for the rest.
- **Four empty screens, not one.** Nothing yet, waiting, went wrong, and filtered to nothing (the docs name the first three). Each has an icon, a line and the action that gets out of it.
- **Every shortcut is discoverable.** Register keys with a label and group, and open the full list with `?`. Local keys only work when their area has focus.
- **A command bar** (Omnibar) for anything reachable by name.
- **Toasts wait for you.** Five seconds by default, but hovering or focusing one stops the clock. One action at most, such as Undo.
- **Segmented control for choosing, button group for doing.** They look alike and mean different things.
- **Sliders report twice:** while moving (update the picture) and on release (do the expensive work).
- **Overlays:** Popover for a small thing attached to a control, Dialog for a decision, Drawer for detail beside the list, Alert only to confirm something serious.

## Check before calling it done

- Keyboard only: reach, use and leave every control, with the ring visible.
- 3:1 for focus and input outlines in both themes. Orange outlines are the weak spot.
- A long table stays quick with realistic data. `table` draws only what's visible; an HTML table doesn't.
- The window at 1280 wide, zoomed to 200%.
