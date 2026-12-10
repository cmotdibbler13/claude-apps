# PC Monitor

A small app that shows how hot the main parts of this PC are, without the wall of numbers.

It watches the **processor**, **graphics card**, **motherboard** and the four **drives**. Everything else it can read is tucked away behind one button.

A second page, **Cores**, answers one question: is the processor using its 16 cores the way it was designed to?

A third page, **Drivers**, answers another: is any driver causing trouble?

It only ever *reads* sensors. It never changes fan speeds, voltages or any other setting.

## What you see

Four rows, each with one main temperature:

| Row | Main number | Smaller numbers |
| --- | --- | --- |
| Processor | Processor temperature | How busy it is (load) |
| Graphics | Graphics card temperature | Load, fan speed (or "fans off" when it is cool enough to stop them) |
| Motherboard | Motherboard temperature | Cooler pump speed, warmest memory stick |
| Drives | One temperature per drive | |

Next to the main number of the first three rows is the highest it has reached since the app was opened ("max"). For a drive, hover the mouse over it to see its highest.

The dot at the top right sums it all up: **All normal**, or which part needs attention.

**Show all sensors** opens the full list (fans, voltages, every core, every memory stick) with a search box. It is closed again every time the app starts.

## What the colours mean

| Colour | Meaning |
| --- | --- |
| Green | Normal |
| Amber | Warm. Worth a glance, not a problem on its own |
| Red | Too hot, or the cooler pump has stopped |
| Grey | That reading is not available |

A temperature of 0 °C or below is treated as "not available": it means the sensor could not be read, not that the part is cold.

A number changes colour straight away. The headline at the top and the tray icon only change after a part has stayed amber or red for **10 seconds**, so a brief spike does not set off a warning.

When a part has stayed in the red for 10 seconds you get one Windows notification. You will not get another for that part until it has cooled back to green.

### The limits

| Part | Amber from | Red from |
| --- | --- | --- |
| Processor | 80 °C | 90 °C |
| Graphics card | 78 °C | 87 °C |
| Motherboard | 60 °C | 75 °C |
| Memory | 55 °C | 70 °C |
| Lexar drives | 79 °C | 89 °C |
| Solidigm drives | 66 °C | 76 °C |

Each drive reports its own warning temperature. Red is that temperature, and amber is 10 °C below it. A drive that does not report one uses 65 °C and 75 °C.

The motherboard row also turns red if the cooler pump reads 0 rpm.

## The Cores page

Click **Cores** at the top of the window. The headline tells you the answer; the rest of the page is the evidence.

### The two halves

This processor (a Ryzen 9 9950X3D) is really two groups of eight cores, and they are not the same:

- **Cache half (games)**, cores 1–8, has a large extra block of very fast memory (96 MB). Games run best here.
- **Speed half**, cores 9–16, has less of that memory (32 MB) but reaches higher speeds. It suits everything else.

Windows is meant to send a game to the cache half and let the other half rest, and to use all 16 cores for heavy work such as a 3D render. This page shows whether that is happening.

Each core shows its speed (GHz) and how busy it is. Each half shows its own temperature and the top speed any of its cores has reached since the app was opened. Hover over a core to see its own highest speed and load.

### "Resting"

A core marked **resting** has been put to sleep by Windows because it is not needed. **That is normal and intended**, not a fault. It wakes in an instant when there is work for it. During a game, seeing the whole speed half resting is the chip working as designed.

### The "Now" line

One sentence about this moment, for example:

- *Light use, 3 resting*
- *Cache half working, speed half resting — a game or similar*
- *All cores working — heavy work such as rendering*

### Set-up checks

Four things have to be right for the chip to share work between its halves properly:

| Check | If it shows ✕ |
| --- | --- |
| AMD cache optimiser running | Reinstall the AMD chipset driver (from the ASUS or AMD website). |
| Game Mode on | Turn on Game Mode in Windows Settings › Gaming. If it says Xbox Game Bar is not installed, install it from the Microsoft Store: Windows uses it to recognise games. |
| Balanced power plan | Windows is on another power plan. AMD recommends **Balanced** for this chip (Control Panel › Power Options). |
| 16 of 16 cores enabled | Some cores are switched off. Check the BIOS. |

Hover over a ✕ to see what to do. The app only reports; it never changes these settings itself.

A grey **–** in place of a tick means that check could not be read just now (Windows did not answer, or the app has only just opened). It is not a fail. The headline then reads *Could not check everything* rather than claiming all is well, and the check is tried again within a minute.

### Since opened

*"12 of 16 cores have run at full load so far"* counts the cores that have been seen working flat out since the app was opened. Open the app, run a render, then look: it should read **All 16 cores have run at full load ✓**, with a believable top speed under each half. That is the simplest proof that every core is pulling its weight.

### Processor errors

Windows keeps a log of faults the processor reports about itself. The last line of the page counts the ones from the past 30 days:

- **none** is what you want.
- **corrected** errors were caught and fixed by the processor. One or two are worth watching; a growing number points to instability (often memory or overclock settings).
- **serious** errors were not fixed. Those usually come with a crash or a restart and are worth acting on.

When Windows names the core, the line does too.

### What the headline means

| Headline | Meaning |
| --- | --- |
| Green **Working as designed** | Every check passed and no errors are logged |
| Amber **Check set-up** | A set-up check failed. The sentence underneath says what to do |
| Amber **… corrected errors logged** | The processor has logged faults it fixed itself |
| Red **… serious errors logged** | The processor has logged faults it could not fix |
| Grey **Checking…** | The app has just opened and is still reading |
| Grey **Could not check everything** | Something could not be read, so the app will not claim all is well |

A small dot appears beside the word **Cores** at the top when that page is amber or red, so you can see it from the Temperatures page.

The tray icon, the status at the top right and Windows notifications stay about **temperatures only**. A set-up check will never set off a warning by the clock.

Speeds and loads update every 2 seconds. The set-up checks and the error log are re-read once a minute.

## The Drivers page

A **driver** is the small piece of software that lets Windows talk to one part of the PC: one for the graphics card, one for each network adapter, and so on. When a driver misbehaves, Windows writes it down in its own log, where nobody looks. This page reads that log for you and says, in plain words, whether there is anything in it worth knowing.

It only ever *reads*. It never updates, removes or restarts a driver, and it never clears the log.

### Parts

Five rows, one for each group of parts:

| Row | What it covers |
| --- | --- |
| Graphics | The graphics card (and the small graphics chip inside the processor) |
| Drives | The drives, and the controllers they plug into |
| Network | Wired network, Wi-Fi and Bluetooth |
| Sound | Sound devices |
| Other | Everything else: USB, the motherboard's own devices, and anything Windows cannot name |

Each row shows a green tick and **No errors**, or what was found:

- **Driver errors**: the part's driver reported that something went wrong. For graphics this is usually a hiccup in a 3D program that the driver recovered from.
- **Bad-block errors** on a drive: Windows could not read part of a drive. Very often this is a worn-out USB stick or memory card. The log does not reliably say which drive, so the page does not guess: if nothing was plugged in at the time, back up and check the drives.
- **Windows reports a problem with …**: a device that is plugged in but not working, for example because no driver is installed for it.
- **The driver for … is not signed**: a maker's driver that Windows could not verify. Rare, and worth replacing with the maker's current one.

Under the finding is a line of advice, and where it helps the row names the device and the date of its driver.

### Windows

Three more rows, for things Windows itself records:

| Row | What it counts |
| --- | --- |
| Blue-screen crashes | Times Windows stopped with a blue screen |
| Shut off unexpectedly | Times the PC lost power or was switched off without shutting down. A power cut or holding the power button counts, so one of these is often nothing |
| Other hardware errors | Faults the hardware reported about itself, apart from the processor's, which are on the Cores page |

### A week of colour, a month of history

- Anything from the **last 7 days** colours its row.
- Anything from **8 to 30 days ago** is shown in grey as an **Earlier:** line. It is there so you can see a pattern, but it does not colour anything: old trouble that has stopped should not keep nagging.
- Anything older than 30 days is not shown, except the date of the last blue-screen crash.

### What the colours mean

| Colour | Meaning |
| --- | --- |
| Green tick | Nothing in the last 7 days |
| Amber dot | Worth a look when you have a moment: driver errors, a device that is not working, an unexpected shut-off, or hardware errors that were corrected |
| Red dot | A blue-screen crash, or a serious hardware error, in the last 7 days |
| Grey dash | That row could not be checked, so the page will not claim all is well |

The headline at the top sums the rows up: **No driver trouble**, **Worth a look** or **Needs attention**, with one sentence saying what was found.

A small dot appears beside the word **Drivers** at the top when the page is amber or red. As with the Cores page, the tray icon, the status at the top right and Windows notifications stay about **temperatures only**: this page never interrupts you.

The page is checked when the app opens and then every 5 minutes. The time of the last check is at the bottom left.

### Show everything

**Show everything** opens two lists. It is closed again every time the app starts.

- **Minor notes**: things drivers wrote in the log that are not counted as trouble, mostly warnings such as "network cable unplugged". They never colour the page. One of them, *Drivers Windows did not load at start-up*, usually names **dam** and **wesp**: two of Windows' own drivers that Windows skips on most PCs. That is normal.
- **Main drivers**: the drivers that came from the makers of your parts (NVIDIA, AMD, Intel, Realtek and so on) rather than with Windows, each with its version, its date and whether it is signed.

### What this page does not do

- It does not check whether a newer driver exists. A driver's date is shown so you can judge for yourself.
- It does not fix, update or remove anything.
- It does not work out *which* driver caused a blue screen. It tells you that one happened and when.
- It does not look at programs that crashed, only at drivers and hardware.

## Changing a limit

The limits live in a small text file:

```
%AppData%\PC Monitor\settings.json
```

Paste that into the address bar of a File Explorer window to find it, open it with Notepad, change a number, save, then exit PC Monitor from its tray icon and open it again.

- `Amber` and `Red` are temperatures in °C. Amber must be lower than red.
- Drives normally use their own built-in warning temperature. `DriveAmberMargin` is how far below it amber starts (10). `DriveFallback` is only used for a drive that does not report one.
- `HoldSeconds` is how long a part must stay amber or red before the headline changes (10).
- `RefreshSeconds` is how often the numbers update (2).

If a limit makes no sense (amber not below red, for example), the app quietly uses the built-in number for that limit.

Take care with the punctuation: if the file cannot be read at all (a missing comma or quote mark is enough), the app ignores the **whole** file and uses the built-in numbers for everything, without saying so. If your change seems to have no effect, that is the likely reason. Deleting the file resets everything.

## The tray icon

Closing the window with the X does not stop the app. It keeps watching from the tray (the small icons by the clock), where its dot shows the same green, amber or red.

- **Click** the dot to open the window.
- **Right-click** it for **Open**, **Start with Windows** and **Exit**.
- **Exit** is the only thing that really closes it.

Windows hides new tray icons under the little **^** arrow. Drag the dot out of there onto the taskbar to keep it in view.

## Why it asks for administrator approval

Reading the motherboard and processor sensors needs a low-level driver (PawnIO), and Windows only allows that with administrator rights. That is the approval prompt you see when the app starts.

If you say No, the app still opens, but several readings, including the processor temperature and the speed of each core, show "not available", and a banner offers to restart it with administrator rights.

## Start with Windows

Right-click the tray dot and tick **Start with Windows**. From then on it starts in the tray when you sign in, already with administrator rights, so there is no approval prompt.

Untick it the same way.

The option is greyed out unless the app is the installed copy and is running with administrator rights (hover over it to see which).

## Installing

Download **PC-Monitor-Setup-*version*.exe** from the [releases page](https://github.com/cmotdibbler13/claude-apps/releases) (look for the newest one named *PC Monitor*), run it and approve the Windows prompt.

- Windows shows a blue **Windows protected your PC** box first, because the installer is not signed with a paid certificate. Click **More info**, then **Run anyway**.
- It puts the app in `C:\Program Files\PC Monitor` and adds **PC Monitor** to the Start Menu. Nothing else needs installing first.
- To update, run a newer installer over the top. If the app was running it is restarted in the tray. Your settings and the Start with Windows choice are kept. The app does not update itself.
- Motherboard and processor readings need the PawnIO sensor driver. The installer tells you if it is missing: `winget install namazso.PawnIO`.

## Building it yourself, or updating after a change to the code

With the source code and the .NET 10 SDK (`winget install Microsoft.DotNet.SDK.10`), double-click **`scripts\Install PC Monitor.cmd`** and approve the one prompt.

It builds the app and installs it to the same place as the installer download, so either can be used over the other.

A new installer download is made by GitHub when the number in `VERSION` changes: set the same number in `VERSION` and in `src\PcMonitor.App\PcMonitor.App.csproj`, and add a section for it to `CHANGELOG.md`.

## If something looks wrong

- **A banner says some sensors need administrator rights:** click *Restart as administrator* in the banner.
- **"Sensors unavailable — retrying":** the app could not read the hardware and keeps trying. After three failed tries in a row the numbers are replaced by "not available" and the dot goes grey, so old readings are never left on screen looking current. If it stays like that, exit and open it again.
- **"Display problem — see error.log":** something went wrong showing a reading. The app keeps trying; if it stays, exit and open it again.
- **A reading shows "not available":** that sensor did not answer. The rest carry on working.
- If the app closes unexpectedly, the reason is written to `%AppData%\PC Monitor\error.log`.

## Removing it

If it was installed with the installer download: Windows Settings › Apps › Installed apps › **PC Monitor** › Uninstall. That also switches off Start with Windows.

If it was only ever installed from the source code with the script:

1. Right-click the tray dot, untick **Start with Windows** if it is ticked, then choose **Exit**.
2. Delete the folder `C:\Program Files\PC Monitor` (Windows asks for approval).
3. Delete the shortcut `C:\ProgramData\Microsoft\Windows\Start Menu\Programs\PC Monitor`.

Either way, your limits and the error log stay in `%AppData%\PC Monitor`; delete that folder too if you want them gone.

## What it cannot show

This motherboard does not let the app read the temperature of the power circuitry around the processor (the "VRM"). The motherboard row shows the pump speed and the warmest memory stick instead.

## For anyone working on the code

```
src/PcMonitor.Core       the rules: limits, colours, wording (no hardware access; fully tested)
src/PcMonitor.Hardware   reads the sensors through LibreHardwareMonitorLib
src/PcMonitor.SystemHealth  asks Windows about the cores, the set-up checks, the devices and the logs
src/PcMonitor.App        the window and tray icon
tests/                   dotnet test
docs/superpowers/        the design and the build plan
```

Run it with made-up readings and no approval prompt: `PcMonitor.exe --demo` (`--demo-hot` to see a temperature warning and every core busy, `--demo-problem` to see a failed set-up check, logged errors, and a Drivers page with every colour on it). A demo copy can be open at the same time as the real app.
