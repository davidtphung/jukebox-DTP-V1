# Bourdon: a music player for 2035 with no front

*A concept by David T Phung. It stands beside Jukebox DTP V1 and doesn't replace it. "Bourdon" is a working name: the drone string under a hurdy-gurdy, the lowest bell in a tower, the note everything else stands on.*

**How to read the claims.** `[S]` has a source, listed at the end. `[A]` is my assumption or a target I chose, to be proved or killed by the prototype. `[2035]` is speculation about parts, licences or platforms that don't exist yet.

---

## 1. Thesis

Streaming on glass is print that hums. It keeps every habit of the page: rows, columns, covers, one item after another, one reader, one point of view. Sound became the thing you get after you finish reading. The eye chooses and the ear is served.

So the message of today's player isn't the song. It is the row. It teaches that music is private inventory, that taste is a profile, and that the next track is a decision somebody's server should make for you. Headphones on, feed down, alone together.

Bourdon starts from the other sense. Hearing has no edges and no front. It takes in everything at once, from everywhere, and a room full of people hears one event. Its message: **music is a place you are in, with whoever is there.** You don't open it, you enter. You don't scroll, you turn. When you leave, it goes on without you.

---

## 2. Acoustic-first interaction model

### The field

Your music isn't a library. It is a landscape heard from the inside.

| Element | What it is | Rule |
|---|---|---|
| **Bourdon** | A quiet two-note drone that names the room you're in. Every room has its own, generated from the room's key. | Always there, 24 dB under the music `[A]`. If it's missing, you're nowhere. |
| **Wells** | Sonic landmarks. Each is a four-second loop made from music you've lived with: Rain Well, Kitchen Well, Your Father's Records. | Fixed in place around you forever. You learn them the way you learn where the fridge hums. |
| **Voices** | Single songs sounding at a distance. | Never more than five at once `[A]`. Past that, a field turns into noise. |
| **Marks** | The earcons. Exactly five: *here, taken, passed, no, gone.* | All pitched to the current song's key and landed on its beat, so feedback never breaks the music. |

Direction means kind. Distance means time: what plays next is close behind you, tonight's last song is far. Loudness means relevance to the room. Those three mappings never change, because a space whose rules move isn't a space.

### Eight core interactions

| # | Name | Replaces | Input | You hear | You feel | How it fails, and what happens then |
|---|---|---|---|---|---|---|
| 1 | **Lean** | Browse | Turn your head 15° or more toward a voice and stay for 600 ms | That voice comes forward 6 dB, the others step back 9 dB. No menu opens, the room rearranges. | One soft pulse on the side you leaned to | You were only looking at a friend. So Lean works only while a thumb rests on the ring. No thumb, no browsing. |
| 2 | **Hum** | Search | Hum, tap a rhythm, or say a name while holding the ring | Three answers, always left, centre and right, each playing the matching bar | Three taps, left to right | Bad pitch or a loud street. If confidence is low, it says "not sure" in a whisper and asks for the rhythm instead of guessing. |
| 3 | **Set down** | Add to queue | Lean to a voice, then press the ring | The song folds into the current one for a single bar, then settles behind you at its place in line | A click with weight. Heavier means sooner. | You set down the wrong one. Lift your thumb and press twice within 5 seconds and it is picked back up. |
| 4 | **Thin** | Skip | Alone: double press. In a room: rest your palm on your ring. | **The vote is audible.** Each palm takes treble away from the song. At half the room it is a murmur, and at the next downbeat it is gone. | The song's pulse weakens under your palm | A small group could bully a room. A palm counts once per song and each person gets three an hour. |
| 5 | **Follow** | Discover | Walk, or roll the ring, toward something faint at the edge | A voice from outside your landscape grows as you approach. Stop, and it stops growing. | A steady tick that speeds up as you close in | It's no good. Turn your back on it. It fades and that well won't call again for a week. |
| 6 | **Knock** | Join a room | Tap your puck twice on the table, the hearth or a friend's puck | Your bourdon and theirs sound together for four beats, and somebody inside answers | Their knock, back through your hand | Nobody answers in 20 seconds. You hear *no*, privately. The room only hears that somebody knocked, never who was refused. |
| 7 | **Pass the aux** | Hand over control | Hold your puck to another person's and turn together, a quarter turn | The song physically travels across the space from you to them | Your dial goes slack, theirs stiffens | One side lets go early. The aux stays where it was. There is never a moment with nobody holding it. |
| 8 | **Hush** | Volume, pause, exit | Cup a hand over one ear or over the puck | The world comes back in over 400 ms. Your music doesn't stop, it moves to the next room. | A slow swell that settles to nothing | You were scratching your ear. Under 700 ms is ignored `[A]`. |

**Voice** is for names only, never for commands you could make with your hand. A room that has to be addressed is a clerk.
**Tempo** is an input too: walk, and with your thumb on the ring the field offers music within 4% of your step.
**Breath** is used once, at the end of the day (section 5), and never to decide anything.

### The visual layer: the Glance

A single line of text on the puck, reflective like paper, dark the rest of the time.

| It appears | It shows | It is allowed because |
|---|---|---|
| You lift the puck to your face | Title and artist, one line, 4 seconds | Names are a print technology and print is better at them |
| Someone asks something of you | Who, what, for how long | Consent should be readable before it is given |
| Sound would be unsafe or unkind | Level, hours left, neighbour warning | A warning in the overloaded sense is no warning |
| You've switched on Score | Lyrics, who is playing what, where it sits around you | For some people this is the front door, not the side door (section 7) |

It never scrolls, never shows a cover, never shows a second line, and never lights up on its own to sell you something. **If a feature needs two lines, it is the wrong feature.**

---

## 3. The LAN-party mesh

### Technical sketch

| Job | How | Numbers |
|---|---|---|
| **Notice each other** | Bluetooth LE advertising with a random ID that changes every 15 minutes | Room hint only, no name. Heard at about 10 to 30 m `[A]` |
| **Know how close** | Ultra-wideband ranging, IEEE 802.15.4z | A maker of a common chip claims about ±6 cm with a clear view. One independent test averaged 25 cm `[S1]`. Every gesture here is designed for 30 cm. |
| **Carry data** | Wi-Fi Aware, phone to phone with no router. Falls back to any shared Wi-Fi or a hearth acting as access point. | On iPhone since iOS 26, iPhone 12 and up `[S2]`. Developers have reported iPhone to Android pairing failures `[S3]`, so the fallback isn't optional. |
| **Let a crowd listen** | Auracast broadcast from the hearth | Listeners only, no limit on receivers, no say in the queue |
| **Agree on the queue** | Every action is a signed entry in a shared log that merges without conflict (a CRDT list, ordered by hybrid logical clock) | Two people adding at once both succeed. Nobody's phone is the server. |
| **Keep it private** | Group keys with MLS (RFC 9420). New key whenever anyone joins or leaves. | You can't hear what happened before you came or after you left |

**Clock sync.** One device is the *keeper*: whichever is plugged in, then whichever has most battery. Others exchange timestamps with it eight times a second, keep only the fastest round trips, and nudge playback speed by at most 300 parts per million, which nobody can hear `[A]`. Two ordinary crystals can drift apart by about 40 ppm, so an unsynced pair is 1 ms out after 25 seconds. If the keeper vanishes, three missed 250 ms heartbeats elect the next one, and the music never notices because everyone already holds the next 8 seconds.

**The trick is that nothing shared is live.** Songs are handed around *before* they're needed, and the mesh only agrees on *when*. A five-minute song at 160 kbps is 6 MB. Giving it to 12 people over a modest 50 Mbps takes about 12 seconds.

| Latency budget | Target `[A]` | Why |
|---|---|---|
| Two speakers in one room | ≤ 1 ms | Sound covers 34 cm in 1 ms. Tighter than that is fixing something a chair can undo. |
| Your earbuds against the hearth | ≤ 10 ms | Safely inside the 25 to 30 ms where one sound starts to become two `[S4]` |
| Your hand to your mark | ≤ 40 ms | Made on the earbud itself, no radio involved |
| Your hand to everybody's ears | ≤ 150 ms, then waits for the beat | The wait is musical, so it reads as timing and not as lag |
| Radio to the earbud | About 86 ms in one published 48 kHz stereo setup `[S5]` | Fine. A delay you *know* can be scheduled around. Only a delay that wobbles hurts. |

**Offline first.** No account, no sign-up, no "connecting". The internet is used for exactly two things, whenever it next shows up: buying music and paying for what was played.

**Rooms live and die like this**

1. **Form.** Two pucks held within 30 cm for 2 seconds. The two bourdons find a shared interval, and that chord is the room.
2. **Grow.** Up to 24 people with a hand on the queue `[A]`. Beyond that you're an audience, on Auracast.
3. **Merge.** Two rooms drift within 6 m and both keepers feel a knock. If someone in each says yes, tempos glide toward each other over 8 bars and the queues interleave one for one. More than 6% apart, nothing is forced: one room's song ends and the other's bourdon carries the gap.
4. **Split.** Walk out in twos and you take a copy of the queue with you.
5. **Dissolve.** Ninety seconds after the last person leaves, the keys are destroyed. The log can't be read again, by anyone, us included.

### Social mechanics

- **The commons.** One queue, belonging to the room. It takes a turn from each person before anyone gets a second. Your songs are your contribution, never your profile.
- **Arriving** is a sound: your bourdon joins the chord. **Leaving** is one too: your note is taken out and the room gets audibly thinner. That's the whole notification system.
- **Where you sit is where you sound.** With earbuds in, a song you set down comes from your chair. You learn who brought what by looking up.
- **Blending.** Songs that fit are matched beat for beat across 4, 8 or 16 bars. Songs that don't fit aren't forced to. They get a clean ending and a breath.
- **Passing the aux** gives one person the order of the next three songs. Then it has to move.
- **The Knot.** When a room dissolves everyone gets the same 60-second piece, composed on the spot from the night's keys, tempos and arrivals, with its bourdon underneath. It holds no names, no recording, and none of the songs. It's a smell, not a photograph.

### Moderation with nobody in charge

| Problem | Answer |
|---|---|
| **Consent** | Nothing you do is heard by others until you knock and are answered. Being near is never joining. |
| **Listening devices** | Microphones run only while your thumb is on the ring. The switch is physical and breaks the circuit. No room ever makes a recording. |
| **Someone's awful** | Any two people put their pucks face down together. That person's key is dropped and the room re-keys in under a second `[A]`. Their music stops with them. Nobody has to announce it. |
| **Someone you've blocked** | Your block list lives on your puck. If they're in the room you are about to enter, you're told privately before you knock. They're told nothing. |
| **A gang removes one person** | Two people can remove, but every removal is audible as the *gone* mark, and the removed person keeps their copy of the queue. Quiet cruelty is what we design against. |
| **Tracking** | IDs rotate, distance is worked out on your own device, and no room is ever logged to a place. |
| **What this can't do** | Someone can come back with a new identity, and no server exists to catch them. The honest protection is physical: they have to be standing there. |

---

## 4. Hardware and form

| | **Stone** (the puck) | **Shells** (the earbuds) | **Hearth** (the room) |
|---|---|---|---|
| **Is** | A river-stone puck with a ring that turns | Open earbuds that leave the ear canal clear | A low speaker with no front |
| **Made of** | Recycled aluminium ring, soapstone-filled ceramic body, 62 mm wide, 95 g | Titanium hook, medical silicone, 6 g each | Fired clay shell, cork foot, wool skirt, 28 cm across |
| **Controls** | Turn, press, palm, tap, tip | Cup, one tap on the bone behind the ear | Knock on it. Lay a hand on it to thin the sound. |
| **Inside** | UWB, BLE, Wi-Fi Aware, wide-band haptic motor, one-line reflective display, 48 hours `[2035]` | Bone-conduction pad and small open driver, head tracking, on-board marks, 10 hours `[2035]` | Six drivers in a ring, one down-firing, mains or 8-hour battery, the usual keeper |
| **Best at** | Intention. Anything you *do*. | Direction. Anything you *find*. | Togetherness. Anything you *share*. |
| **Worst at** | Being heard | Bass, noisy trains | Being private |
| **Alone it is** | A complete player with any headphones | A compass with no hand | A campfire waiting for people |

The Hearth has no front on purpose. Every speaker with a front makes an audience. This one makes a circle.

---

## 5. A day in the life

Noor pulls the door shut and rests a thumb on the stone. The morning is already around her: Rain Well to the left, her father's records low behind. She leans left. Rain comes closer. She presses, and it sets itself against her footsteps.

On the train something faint pulls from the edge, a clarinet, badly recorded, wonderful. She rolls the ring toward it for two stops. It grows. She sets it down for later and doesn't know its name. She doesn't check.

The cafe hums a fifth she hasn't heard before. A room. She taps the stone twice on the counter, and across the floor somebody's knuckle answers. Her note slides in under theirs. Four strangers, one song, everybody reading. When it drags, she lays down a palm. So does the man by the window. The cymbals go, then the voice, then it's over, and nobody has said a word. He grins.

Evening, Theo's flat. Eleven stones on the table, coats on the bed. The hearth is warm to touch. The next room arrives through the wall, a knock, a yes, and for eight bars two parties lean toward each other until they are one. Noor's clarinet comes from Noor's chair. Everyone turns to look at her. She holds her stone to Ilse's, they turn, and the song walks across the room.

At one, the chord thins, note by note, coat by coat.

She wakes alone. The room is gone and can't be fetched. She holds the stone to her chest, breathes out slowly, and it plays the Knot: sixty seconds, no names, the whole night in it. The clarinet's key is in there somewhere. Rain on the actual window. She lies still and lets the two rains disagree.

---

## 6. McLuhan audit

The tetrad: what does it enhance, what does it push aside, what does it bring back, and what does it flip into when it's pushed too far?

| Feature | Extends | Makes obsolete | Brings back | Flips into |
|---|---|---|---|---|
| **The field and its wells** | The ear's sense of place | The list, the grid, the cover | The songline, the memory palace | A house you never leave: you only visit wells you know |
| **Lean** | The turn of the head | The scroll and the search box | The village square, overheard | Surveillance of attention, if anyone ever logs it |
| **Thin, the audible vote** | The murmur of a crowd | The like, the skip button | The groundlings, the slow handclap | Mob rule: nothing strange survives |
| **Knock and be answered** | The hand at the door | The follow, the friend request | Hospitality, the threshold | The gated club |
| **The commons queue** | The shared meal | The personal playlist, the profile | The jukebox, the ceilidh | Politeness: everyone plays what offends nobody |
| **Pass the aux** | The handshake | The admin role | The talking stick, the loving cup | Performance anxiety |
| **Serverless mesh** | The body's own radius | The platform, the feed | The LAN party, the tribal drum | The bunker: rooms with no outside |
| **The Hearth** | The fire | The stage, the stereo's sweet spot | The hearth itself, the wireless in the kitchen | Muzak: warmth nobody listens to |
| **The Knot** | Memory by ear | The photo dump, the year-end recap | The folk tune that outlives the evening | A relic trade, if it can ever be bought |
| **The Glance** | The eye, for one second | The home screen | The marquee, the spine of a record | A phone |

The last cell is the one to be afraid of. Every pressure in the industry pushes the Glance to grow. The one-line rule is a treaty.

---

## 7. Risks and critique

**1. "You've built a music player that shuts out deaf people."**
As first drafted, yes. The change: every interaction above has a *felt* version that is complete by itself, not an echo of the sound. The Stone and the Hearth carry four bands of vibration placed around the body, kept inside C1 to G5, the range one study recommends for music felt through the skin `[S6]`, so high detail becomes rhythm. The same study found no significant difference in fingertip sensitivity between hearing people and people with severe or profound hearing loss, and found that the feet pick up low notes better than fingertips when the contact is larger. That is why the Hearth has a driver pointing at the floor. On-skin vibration has been found to give Deaf listeners a more nuanced sense of the music `[S7]`. **Score** (live text of words, parts and positions) can stay on permanently and ignores the one-line rule. Two of the ten testers are deaf or hard of hearing, both paid as co-designers.

**2. "You're going to make the world louder."**
The Hearth starts capped at 75 dB(A) at one metre `[A]`. A Stone left by the door listens for level only, and after 22:00 if the music is more than 3 dB over the hallway, the room moves into everyone's earbuds without stopping. Each Shell keeps a weekly sound allowance on the WHO and ITU basis of 80 dB for 40 hours `[S8]`, and thins the treble as you approach it, so you *hear* your limit coming. A room can never be set above the WHO venue limit of 100 dB(A) averaged over 15 minutes `[S8]`.

**3. "With no list, nobody will ever find anything."**
A fair hit for exact retrieval, so names stay first class. Say a title and you have it, in one step. Follow is for what you *couldn't* have named, and one of your five voices is always from outside your landscape. New users get three wells on day one, not thirty.

**4. "Artists get nothing from a system with no server."**
The change: every play writes a signed receipt on the devices that heard it, and pays when any of them next goes online. **A room of eight pays eight times**, because eight people listened. Receipts carry the song and a head count, never who or where. Songs passed through the mesh are locked and expire with the room. This needs a room licence from rights holders that doesn't exist today `[2035]`, and without it Bourdon plays only music somebody in the room owns, and artists who opt in.

**5. "This is a machine for cliques."**
Tribes are what acoustic space *does*, so the counterweight has to be structural. **The stranger's seat:** every seventh place in the commons is held for someone who isn't in the room, filled by a passer-by, a merged room, or a local artist. If nobody fills it, the room gets one bar of its own bourdon in that place, and hears the empty chair. Rooms also can't be locked to a list of people. You can decline a knock. You can't disappear from the street.

---

## 8. Prototype plan: 30 days

**The question to answer:** can five people run an evening's music together for an hour without looking at a screen, and will they want to do it again?

**Parts** (rough prices, check before buying)

| Part | Does | About |
|---|---|---|
| Raspberry Pi 5 and a small amp | Keeper, access point, local web server, no internet | $120 |
| 4 cheap speakers with ESP32 Snapcast clients | The Hearth, as a ring | $140 |
| 5 ESP32-S3 boards, rotary encoders, DRV2605L haptic drivers, IMUs | Stones, in 3D-printed shells filled with sand | $200 |
| 2 UWB development kits | The aux gesture. The other pucks fake it with a button. | $100 |
| Testers' own phones and open-ear headphones | The field, using Web Audio HRTF panning | $0 |

**What's borrowed.** Snapcast already does synchronised rooms, and its authors state typical deviation below 0.2 ms `[S9]`. That figure is for the main client, so measure the ESP32 one and don't trust it. The shared queue, one-turn-each order, key and tempo ranking and beat-matched blending come straight from Jukebox DTP V1.

**What's faked, and said so.** Head turns come from an IMU clipped to the headphones. Wells are hand-made loops. Merging is triggered by an operator. The Pi is a server, so "serverless" isn't being tested, only what it feels like.

| Days | Build | Done when |
|---|---|---|
| 1 to 4 | Pi access point, four speakers in sync | Two speakers record within 1 ms of each other on one microphone, over an hour |
| 5 to 9 | The field: five voices, three wells, Lean | 8 of 10 blindfolded tries land on the right voice |
| 10 to 14 | The Stone: ring, press, palm, five marks | Hand to mark under 40 ms, filmed at 240 frames a second |
| 15 to 18 | Commons queue, Knock, Set down, audible Thin | Five people build a queue with every phone face down |
| 19 to 21 | Pass the aux, the beat-matched blend, the Knot | Aux passes 9 times in 10 |
| 22 to 23 | Felt versions, Score, loudness cap | A deaf co-designer says what's missing, and it gets fixed |
| 24 | Dress rehearsal with friends, cut whatever broke | One hour, no restarts |
| 25 to 28 | The user test | 10 people, two evenings of five |
| 29 to 30 | Write-up, film, decide | Go, change or stop |

### Test script: 10 people, two groups of five

**Who.** Two deaf or hard of hearing, one blind or low vision, two over 60, at least two who came knowing nobody. Everyone signs consent. Nothing is recorded except video of hands, and anyone can turn that off.

**Before (5 min).** "This plays music. It has no screen to learn. I won't help unless you ask. Say what you think is happening, out loud."

**Alone (15 min each)**
1. "Something is playing around you. Find the one that sounds like rain and bring it closer." *Lean, time taken*
2. "Get a song you know by humming it." *Hum, tries*
3. "Save something for later, then change your mind." *Set down, undo*
4. "Find something you've never heard, and tell me when you'd stop." *Follow*
5. "Point to where the next song is." *Did they build a map?*

**Together (60 min)**
6. "There's a room on that table. Join it." *Knock, without instruction*
7. "Between you, keep the music going for half an hour." *No other prompt. Count turns, thins, phones picked up.*
8. A plant sets down something terrible. *Does Thin feel fair or cruel?*
9. "Let someone else take over." *Aux*
10. The operator merges the two rooms, then ends one. *What do people do with the silence?*

**After (10 min).** Play the Knot. "What is this?" Then: "What did you miss about your phone?" "When did you feel left out?" "Who brought the clarinet?" *If they remember who, the space worked.*

| It passes if | It's in trouble if |
|---|---|
| Median screen time under 30 seconds an hour | Phones come out to check a title more than 3 times a person |
| 8 of 10 join a room without help | Anyone knocks and thinks it's broken |
| 7 of 10 point correctly to the next song | People guess: the space is decoration |
| Both deaf testers finish every task | Either one needs a hearing person's help |
| 7 of 10 want another evening | They praise the hardware and don't ask for the music |

---

## What I cut from my own first draft

| The weak idea | Why it was weak | What took its place |
|---|---|---|
| **Breathe out to skip** | Nobody breathes on purpose while talking, laughing or running. It misfires all day and makes your body a button. | **Thin.** Skipping became something a room does together and can hear itself doing. Breath survives only where you're lying still. |
| **Everyone jams live over the mesh** | Physics. Players lose time together once one-way delay passes about 25 to 30 ms `[S4]`, and one published Bluetooth setup spends about 86 ms by itself `[S5]`. It would feel broken every night. | **Nothing shared is live.** Agree on *when*, hand out the music early, land everything on the beat. |
| **The room records the evening as a keepsake** | It turns a room into a wiretap, copies songs nobody licensed, and rebuilds the photo dump. | **The Knot.** Composed from the shape of the night. Contains nobody and betrays nobody. |

---

## Assumptions, all in one place

- Every number marked `[A]` is a design target. None has been measured. Days 1 to 24 exist to break them.
- Phones will let an app hold a Wi-Fi Aware room open with the screen dark. Today the iPhone and Android halves don't reliably meet.
- Battery life and size in section 4 are what I'd ask a 2035 supplier for, not what one offers.
- The room licence in section 7 is a negotiation, not an engineering task, and is the likeliest thing to sink this.
- McLuhan is used here as a tool for asking what a design does to people. He'd probably have found the product hilarious.

## Sources

1. UWB ranging: [±6 cm, the vendor's figure as repeated in Margiani et al.](https://arxiv.org/abs/2312.13672), and [25.1 cm mean in a test of a commercial module](https://ieeexplore.ieee.org/document/10737815/)
2. [Apple, Wi-Fi Aware](https://developer.apple.com/documentation/wifiaware.md), and [heise on why it arrived](https://heise.de/-10446649)
3. [Apple developer forum thread on iPhone to Android pairing](https://developer.apple.com/forums/thread/790195). Developer reports, not an official statement, and it may have been fixed since.
4. Playing together over a delay: [ensemble threshold review](https://arxiv.org/pdf/1808.09405), and [telematic performance, citing Haas 1949 on hearing two sounds as one](https://eprints.whiterose.ac.uk/126501/1/JMTE_10_2_3_art_2_Telematic_Performance_and_the_Challenge_of_Latency.pdf). The threshold moves with the music and the players.
5. [ST's LE Audio latency table](https://wiki.st.com/stm32mcu/wiki/Connectivity:Bluetooth_LE_Audio_-_STM32WBA_LC3_Codec), 85.9 ms for one 48 kHz stereo setup. One configuration, not a limit.
6. [Hopkins et al. 2016, musical notes presented to the skin, PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0155807)
7. [Cavdir, audio-tactile music with a Deaf co-designer, Frontiers in Computer Science](https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2023.1162758/full)
8. [WHO and ITU safe listening devices standard](https://who.int/publications/i/item/9789241515276), and the [WHO standard for venues and events](https://www.who.int/publications/i/item/9789240043114)
9. [Snapcast](https://github.com/snapcast/snapcast)

I read these as abstracts and search excerpts, not full papers, so check them before quoting them anywhere formal.

On acoustic space and the tetrad: Marshall McLuhan, *Understanding Media* (1964), and Marshall and Eric McLuhan, *Laws of Media* (1988).
