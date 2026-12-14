import * as tunestreet from "./handler/tunestreet";
import * as fantasia from "./handler/fantasia";
import * as sunny from "./handler/sunny";
import * as lapistoria from "./handler/lapistoria";
import * as eclale from "./handler/eclale";
import * as usaneko from "./handler/usaneko";
import { buildPopnCustomIfs, clearPopnGeneratedAssets, getPopnAssetStorage, getPopnAssetUpdateLog, getPopnCustomIfsCatalog, restorePopnCustomIfs, syncPopnDecorationAssets } from './handler/webui';
import * as cardless from './handler/cardless';
import * as playOptions from './handler/options';
import * as playShare from './handler/playshare';
import { Rivals } from "./models/common";

const getVersion = (req: any) => {
  switch (req.gameCode) {
    case 'K39':
      return tunestreet;
    case 'L39':
      return fantasia;
    case 'M39':
      return sunny;
  }
}

export function register() {
  R.GameCode('K39');
  R.GameCode('L39');
  R.GameCode('M39');

  R.Config("enable_score_sharing", {
    name: "Score sharing",
    desc: "Enable sharing scores between versions (your own records). Rivals always show their records of the version being played.",
    type: "boolean",
    default: true,
  });

  R.Config("sunny_event", {
    name: "Sunny Park event",
    desc: "Event running in Sunny Park (only one at a time). Pop'n Walker: walk the map; Wai Wai Pop'n Zoo: raise the animals.",
    type: "string",
    options: [
      "Pop'n Walker - Phase 1",
      "Pop'n Walker - Phase 2",
      "Pop'n Walker - Phase 3",
      "Wai Wai Pop'n Zoo - Phase 1 (Elephant)",
      "Wai Wai Pop'n Zoo - Phase 2 (Dog)",
      "Wai Wai Pop'n Zoo - Phase 3 (Alpaca)",
      "Wai Wai Pop'n Zoo - Phase 4 (Cow)",
    ],
    default: "Wai Wai Pop'n Zoo - Phase 4 (Cow)",
  });

  R.Config("enable_force_unlock", {
    name: "Unlock all songs",
    desc: "Force unlocking all songs (Tune Street town mode songs, Lapistoria and later).",
    type: "boolean",
    default: true,
  });

  R.Config('popn_m39_root_dir', {
    name: 'Game Data Directory',
    desc: 'Select the game data root: the folder that contains plain_data. Do not select plain_data or tex itself. Asset refresh also reads optional musicdb/charadb XML files from data_mods.',
    type: 'string',
    default: '',
  });

  R.Route(`message.get`, async (_req, _data, send) => {
    return send.object({
      message: K.ATTR({ expire: "300", status: "0" }),
    });
  });

  R.Config('cardless_login', {
    name: 'Cardless login (High Cheers)',
    desc: 'Show a 2D code on the High Cheers entry screen. A phone on the same network opens it with its camera and picks a profile; the card registered to that profile is logged in. The WebUI must be reachable from the phone (bind in config.ini). Restart the game after changing it: the game reads the service list when it starts.',
    type: 'boolean',
    default: true,
  });

  R.Config('cardless_url', {
    name: 'Cardless login address',
    desc: 'Address of this WebUI as the phone reaches it, for example http://192.168.0.4:8083. Leave empty to use the LAN address of this PC and the WebUI port.',
    type: 'string',
    default: '',
  });

  // sppass: the service behind the cardless login; the game shows the 2D code only when it is listed
  R.ExtraModuleHandler((model) => {
    if (!model.startsWith('M39')) return [];
    return cardless.isEnabledFor(model) ? ['local3', 'sppass'] : ['local3'];
  });

  // the game sends these as GET requests, which CORE does not route by itself
  cardless.installXrpc11Bridge();
  R.Route(`sppass.open`, cardless.open);
  R.Route(`sppass.lookup`, cardless.lookup);
  R.Route(`sppass.close`, cardless.close);
  R.Config('option_tutorial', {
    name: 'Option screen tutorial (High Cheers)',
    desc: 'When the game shows the tutorial of the option screen: first = until the card played High Cheers once, always = every credit, never.',
    type: 'string',
    options: ['first', 'always', 'never'],
    default: 'first',
  });

  R.Config('play_share', {
    name: 'PLAY SHARE (High Cheers)',
    desc: 'Show the PLAY SHARE button on the result screen. A result shared with it is kept in the Play Share Gallery of the WebUI profile page. The game also shows its e-amusement app marks on the net battle results while this is on. Applies from the next card login.',
    type: 'boolean',
    default: true,
  });

  R.WebUIEvent('pnmOptionFields', playOptions.getFields);
  R.WebUIEvent('pnmGetProfileOptions', playOptions.getProfileOptions);
  R.WebUIEvent('pnmSaveProfileOptions', playOptions.saveProfileOptions);
  R.WebUIEvent('pnmApplyChartOptions', playOptions.applyChartOptions);
  R.WebUIEvent('pnmListChartOptions', playOptions.listChartOptions);
  R.WebUIEvent('pnmSaveChartOptions', playOptions.saveChartOptions);
  R.WebUIEvent('pnmClearChartOptions', playOptions.clearChartOptions);
  R.WebUIEvent('pnmSaveOptionDefaults', playOptions.saveDefaults);

  R.WebUIEvent('pnmCardlessProfiles', cardless.listProfiles);
  R.WebUIEvent('pnmCardlessLogin', cardless.login);

  R.WebUIEvent('updatePnmPlayerInfo', async (data: any) => {
    await DB.Update(data.refid, { collection: 'profile' }, { $set: { name: data.name } });
  });

  R.WebUIEvent('getPnmAssetUpdateLog', getPopnAssetUpdateLog);
  R.WebUIEvent('getPnmAssetStorage', getPopnAssetStorage);
  R.WebUIEvent('getPnmCustomIfsCatalog', getPopnCustomIfsCatalog);
  R.WebUIEvent('getPnmPlayShares', playShare.listShares);
  R.WebUIEvent('deletePnmPlayShare', playShare.deleteShare);
  R.WebUIEvent('clearPnmGeneratedAssets', clearPopnGeneratedAssets);

  R.WebUIEvent('updatePnmDecoration', async (data: any) => {
    const refid = String(data.refid || '').trim();
    const seals = Array.from({ length: 7 }, (_, index) => Number.parseInt(String(data[`seal${index}`] || 0), 10));
    const seat = Number.parseInt(String(data.seat || 0), 10);
    if (!refid || seals.some((id) => !Number.isInteger(id) || id < 0) || !Number.isInteger(seat) || seat < 0) {
      return;
    }

    // only these fields, kept over the game's copy if the card is playing (options.ts saveProfileFields)
    const values: { [name: string]: number } = { seat, profile_item_type: seals[0] === 0 ? 0 : 3, profile_item_id: seals[0] };
    seals.forEach((id, index) => values[`seal_${index}`] = id);
    await playOptions.saveProfileFields(refid, values);
  });

  R.WebUIEvent('syncPnmDecorationAssets', syncPopnDecorationAssets);
  R.WebUIEvent('buildPnmCustomIfs', buildPopnCustomIfs);
  R.WebUIEvent('restorePnmCustomIfs', restorePopnCustomIfs);

  R.WebUIEvent('updatePnmTouchTheme', async (data: any) => {
    const refid = String(data.refid || '').trim();
    const touchTheme = Number.parseInt(String(data.touch_th), 10);
    if (!refid || !Number.isInteger(touchTheme) || touchTheme < 0 || touchTheme > 9999) return;
    await playOptions.saveProfileFields(refid, { touch_th: touchTheme });
  });

  R.WebUIEvent('updatePnmPlayCustomize', async (data: any) => {
    const refid = String(data.refid || '').trim();
    const laneCover = Number.parseInt(String(data.lane_cover), 10);
    const stageBk = Number.parseInt(String(data.stage_bk), 10);
    const highlight = Number.parseInt(String(data.highlight), 10);
    if (!refid || [laneCover, stageBk, highlight].some((value) => !Number.isInteger(value) || value < 0 || value > 9999)) return;
    await playOptions.saveProfileFields(refid, { lane_cover: laneCover, stage_bk: stageBk, highlight });
  });

  // Rivals UI management
  R.WebUIEvent('deleteRival', async (data: any) => {
    const rivals = await DB.FindOne<Rivals>(data.refid, { collection: 'rivals' }) || { collection: 'rivals', rivals: [] };
    const idx = rivals.rivals.indexOf(data.rivalid);
    if (idx >= 0) {
      rivals.rivals.splice(idx, 1);
      await DB.Update(data.refid, { collection: 'rivals' }, rivals);
    }
  });

  R.WebUIEvent('addRival', async (data: any) => {
    const refid = data.refid.trim();
    const rivalid = String(data.rivalid || '').trim();
    if (!rivalid || rivalid == refid) return;
    const profile = await DB.FindOne(rivalid, { collection: 'profile' });
    if (profile != undefined && profile != null) {
      const rivals = await DB.FindOne<Rivals>(refid, { collection: 'rivals' }) || { collection: 'rivals', rivals: [] };
      if (rivals.rivals.length < 4 && rivals.rivals.indexOf(rivalid) < 0) {
        rivals.rivals.push(rivalid);
        await DB.Upsert(refid, { collection: 'rivals' }, rivals);
      }
    }
  });

  // Route management for PnM <= 21
  R.Route(`game.get`, async (req, data, send) => getVersion(req).getInfo(req, data, send));
  R.Route(`playerdata.new`, async (req, data, send) => getVersion(req).newPlayer(req, data, send));
  R.Route(`playerdata.conversion`, async (req, data, send) => getVersion(req).newPlayer(req, data, send));
  R.Route(`playerdata.get`, async (req, data, send) => getVersion(req).read(req, data, send));
  R.Route(`playerdata.set`, async (req, data, send) => getVersion(req).write(req, data, send));
  R.Route(`playerdata.friend`, async (req, data, send) => getVersion(req).friend(req, data, send));
  
  R.Route(`playerdata.town`, async (req, data, send) => tunestreet.map(req, data, send));

  // For Pnm >= 22, each game set his own route
  lapistoria.setRoutes();
  eclale.setRoutes();
  usaneko.setRoutes();

  R.Unhandled((_req: EamuseInfo, _data: any, send: EamuseSend) => send.success());
}
