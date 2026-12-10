# PC Monitor: what changed

## 1.2.1

The first version with an installer download.

- **Temperatures**: processor, graphics card, motherboard and drives at a glance, with everything else behind one button.
- **Cores page**: whether a Ryzen X3D processor is using its two halves as designed, with the four set-up checks.
- **Drivers page**: driver errors per part, blue-screen crashes, unexpected shut-offs and hardware errors from the last 30 days.
- Fixes since 1.2.0: no false "nothing resting"; set-up ticks turn grey when their check is stuck; the Drivers page cannot hang waiting on Windows, and never reads "no errors" from a log it could not read; demo copies say so in the title bar.

Windows will show a blue "Windows protected your PC" box when you run the installer, because it is not signed with a paid certificate: click **More info**, then **Run anyway**.

Motherboard and processor readings need the PawnIO sensor driver (`winget install namazso.PawnIO`).
