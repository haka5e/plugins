# Pop'n Music

Plugin Version: **v4.3.1**

## Supported Versions
- pop'n music 19 Tune Street
- pop'n music 20 fantasia
- pop'n music Sunny Park
- pop'n music Lapistoria
- pop'n music éclale
- pop'n music Usagi to Neko to Shōnen no Yume
- pop'n music peace
- pop'n music Kaimei riddles
- pop'n music Unilab
- pop'n music Jam&Fizz
- pop'n music High Cheers

High Cheers support is tested with Asphyxia CORE **v1.60b**. Older game
versions require Asphyxia CORE **v1.31** or later.

The Custom IFS Builder needs no Python installation or external tools. It
keeps the original slot 0001 archive beside the game file as
`.asphyxia-original`. Restore the original assets before updating the game
data; the plugin refuses to replace files that no longer match its recorded
state.

## Changelog

### 4.3.1
* Custom IFS: Builds and verifies archives without Python or external tools
* Custom IFS: Adds rollback, per-game previews, and protection against externally modified files
* High Cheers: Preserves converted Jam&Fizz scores and per-song options when score sharing is disabled
* All versions: Prevents shared default state and makes legacy score migration retry-safe

### 4.3.0
* WebUI Customization: Add image cropping and custom IFS building for touch panels and lane covers
* WebUI Customization: Replace stock slot 0001 with automatic original backup and restore support

### 4.2.3
* High Cheers: Make WebUI Asset Update self-contained with a built-in IFS texture extractor
* High Cheers: Extract music and character catalogs directly from game data

### 4.2.2
* High Cheers: Fix WebUI play data score/medal display, per-song options, and high-score handling
* Jam&Fizz: Fix version detection, per-song option saving, repeated tutorial prompts, and profile conversion

### 4.2.1
* Save data bug fixes
* WebUI Playdata added
* WebUI Customization added (not fully complete)
* WebUI Asset Update added

### 4.1.0
* Jam&Fizz: Support added

### 4.0.0
* Unilab: Support added
* Lapistoria+ : Add Force Unlock
* Remove non-core Asphyxia data import
* Bugfix: Send correct number of Goods

### 3.0.0
* Kaimei riddles: Support added
* Usaneko: Add Daily Missions support
* Usaneko/Peace/Kaimei: Remove game id check for Omnimix

### 2.2.3
* All: Send 0 if clear_type is not existing.

### 2.2.2
* Usaneko/Peace: Add Omnimix support (songs with id >= 3000).

### 2.2.1
* Tune Street: User customization is now saved
* Fix 1.x to 2.x conversion code when there are multiple profiles

### 2.2.0
* Tune Street: Add Town Mode + enable Net Taisen (only CPU will works)
* Some fixes

### 2.1.0
* Add rivals support (except for Tune Street)
* Some fixes

### 2.0.0
* Big rewrite/reorganization of the code
* Add support for Tune Street, fantasia, Sunny Park, Lapistoria
* Add automatic convertion from plugin v1.x data to v2.x
* Enable/disable score sharing between versions
* Various fixes

#### 1.2.0
* You can change your profile name
* You can enable/disable the pop'n 25 event archive event
* Net Taisen disabled on 24/25 (code not implemented)

#### 1.1.0
Update phase data : All versions are on latest phase.

#### 1.0.0
Initial Release.

## Known limitations
* No rival support for Tune Street
* Some stats are not implemented
