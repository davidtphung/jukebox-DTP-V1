# Design

How Marble looks, moves and answers back. The numbers here are read from the code, so if one of them changes in `src/ui`, change it here too. The same rules are drawn in the [Figma file](https://www.figma.com/design/tWc7LAWsEjN34G16GriFUs), with screens in light and dark, components, motion and a prototype.

## The idea

One room, one set. Someone plays the music, everyone else adds to it, and songs run into each other. Every view has one main button. Black, white and one accent colour, so the covers are the only loud thing on the page.

## Name and logo

**Marble.** A marbled record is pressed from two or more colours melted together, and no two come out alike. That's what a blend is. In a sentence it's Marble, with a capital. Only the logo is all lowercase.

The drawing is one ribbon and two caps on a ball that leans 23.4 degrees, the same as Earth. Every ribbon edge is a line of constant longitude minus latitude, at 24.7 and 65.3 degrees either side of the middle. The ball is cropped at 95.5 percent of its radius, before the ribbons thin out to hairs. On the 48 by 48 grid that crop is a circle of radius 22.56, sharp tips are rounded with 0.9 and blunt corners with 5.5. The outlines are in `src/ui/brand.tsx`, and the lettering is Outfit SemiBold, which is free to use under the SIL Open Font License. Files for other places are in [`brand/`](brand).

| | |
| --- | --- |
| Marble and name | The usual form, wherever there's room. No smaller than 20 px tall |
| Marble alone | App icon, browser tab, profile picture. No smaller than 16 px |
| Space around it | Half a marble on every side. No text, edge or other logo inside that |
| Colour | Black on white (19.8 to 1) or white on black (21 to 1). White also works on the accent blue (5.8 to 1) |
| On a cover or photo | The white one, and only where the picture is dark behind it |

Please don't stand it upright, outline it, stretch it or put it in a box of its own inside the app. The app never colours the logo, because the covers are the only loud thing on the page.

## How people move through it

**Host.** Start page, add a song or press Demo songs, and the room exists. Invite shows a code to scan. From there: browse covers, steer the queue, open Jukebox render or Room settings. New room starts again.

**Guest.** Scan the code, give a name, and they're in. No account, nothing to install. They add songs, move or remove their own, vote to skip, and say whether they liked a change.

**A YouTube playlist.** Paste the link, and YouTube's own player shows for the second or two it takes to read the list. Nothing plays yet, and no API key is needed. Then it says how many songs went in, and how many were left out and why. A video opened from inside a playlist goes in by itself, with *Add the playlist* one press away.

**iPod view.** The same room behind a click wheel. Menu: Now Playing, Cover Flow, Up Next, Add Songs, Settings, Room View.

## Motion

One curve for things that arrive: `cubic-bezier(0.22, 1, 0.36, 1)`. It starts fast and settles, so nothing makes people wait.

| What | How |
| --- | --- |
| Button press | Shrinks to 96 percent in 120 ms |
| Switch | Thumb slides in 300 ms, track changes colour in 200 ms |
| Sheet | Rises 24 px and fades in over 320 ms, the page behind dims in 200 ms |
| Menu | Fades in over 120 ms |
| Message | Rises in 300 ms, stays 5 seconds, or 8 with Undo, and waits while you point at it |
| Cover Flow | A spring, stiffness 260 and damping 30, that settles in about a third of a second |
| Dotted marble | One turn every 40 seconds, only while music plays |

Covers at the side turn 60 degrees and sit 170 px back. Spotify covers stay flat and whole, because Spotify asks for its artwork to be left alone.

**Reduce Motion** flattens the covers, stops the marble and makes everything else instant. Nothing is only said through movement.

## Touch, mouse and wheel

| Where | What it does |
| --- | --- |
| Covers, drag | Follows the finger after 6 px, one cover every 90 px, then springs to the nearest |
| Covers, trackpad | One cover every 50 px, sideways only, so the page still scrolls |
| Covers, tap | A side cover comes to the middle, the middle one opens |
| Click wheel, turn | Starts after 10 degrees, then one step every 24 |
| Click wheel, side buttons | Tap for the start of the song or the next one, hold for 5 second jumps every 400 ms |
| Click wheel, centre | Chooses. In Now Playing it switches between volume and position |
| Page, drop files | Adds them |

Every target is at least 44 px.

## Keyboard

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| Left and Right | Browse covers, or move 5 seconds on the position bar |
| Shift + Left, Shift + Right | Start of the song, next song |
| Up and Down | Move through the queue, or change the volume |
| Return | Open what a song can do |
| Option + Up or Down | Move your own song |
| Delete | Remove a song, with Undo |
| / | Go to the link field |
| M | Menu, in iPod view |
| Escape | Close, or leave iPod view |
| ? | Show this list |

Single letter keys can be switched off, for people who use voice control.

## When something goes wrong

Say what happened, say what still works, and offer the way out.

| What happened | What it says |
| --- | --- |
| Offline | You're offline. The music keeps playing on the device that plays it. *Try again* |
| Host has gone | Waiting for them. The queue's safe, and it starts again when they return. |
| Songs still being analysed | You can play now, blends get better as this finishes. |
| Upload stopped | The upload was interrupted. |
| File too big | That file is larger than 120 MB. |
| Old or wrong link | That room has closed, or the link is wrong. |
| Private or empty playlist | YouTube wouldn't open that playlist. It may be private or empty. |
| YouTube refuses a video | YouTube won't play this here. Its owner may keep it on YouTube, or YouTube wants you to sign in there first. *Try again* |
| A page that blocks other sites | YouTube and Spotify links can't open on this page. Your own files and the demo songs work. *Open the full site* |
| Song removed | A message with *Undo*, and it stays in Recently removed |

## Writing

Plain words, short sentences, the way you'd say it to a friend. Name what a button does, not what it is. Never blame the person.
