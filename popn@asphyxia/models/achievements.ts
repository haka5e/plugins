export interface Achievements {
  collection: 'achievements',
  version: string,
}

export interface AchievementsTuneStreet extends Achievements {
  version: 'v19',

  apply: string[],
  bought_flg: number[],
  build_flg: number[],
  chara_flg: number[],
  event_flg: number[],
  base: number[],
  building: {
    [id: number]: number[]
  }
  play_type: number
}

export interface AchievementsLapistoria extends Achievements {
  version: 'v22',

  achievements: {
    [stamp_id: string]: number;
  };

  stories: {
    [id: string]: {
      chapter_id: number;
      gauge_point: number;
      is_cleared: boolean;
      clear_chapter: number;
    };
  };

  items: {
    [key: string]: number;
  };

  charas: {
    [chara_id: string]: number;
  };
}

export interface AchievementsEclale extends Achievements {
  version: 'v23',

  medals: {
    [id: string]: {
      level: number;
      exp: number;
      set_count: number;
      get_count: number;
    };
  };

  items: {
    [key: string]: number;
  };

  charas: {
    [chara_id: string]: number;
  };
}

export interface AchievementsUsaneko extends Achievements {
  version: 'v24' | 'v25' | 'v26' | 'v27' | 'v28' | 'v29',

  areas: {
    [id: string]: {
      chapter_index: number;
      gauge_point: number;
      is_cleared: boolean;
      diary: number;
    };
  };

  courses: {
    [id: string]: {
      clear_type: number;
      clear_rank: number;
      total_score: number;
      update_count: number;
      sheet_num: number;
    };
  };

  fes: {
    [id: string]: {
      chapter_index: number;
      gauge_point: number;
      is_cleared: boolean;
    };
  };

  missions: {
    [id: string]: {
      gauge_point: number;
      mission_comp: number;
    };
  };

  items: {
    [key: string]: number;
  };

  charas: {
    [chara_id: string]: number;
  };

  stamps: {
    [stamp_id: string]: number;
  };

  riddles: {
    [id: number]: {
      kaimei_gauge: number;
      is_cleared: boolean;
      riddles_cleared: boolean;
      select_count: number;
      other_count: number;
    };
  };

  team: Team[];
  battery: Battery[];
  order: Order[];
  neon_lamp: NeonNeko[];
  neko_stamp: NeonNeko[];
  basket_id: number;
  baskets: Basket[];

  navi?: { [navi_id: string]: number };     // NAVI-kun friendship

  // High Cheers
  ex_info?: { [music_num: string]: { point: number; ex_gauge_lv: number[]; clear_lv: number[] } };
  ensta?: { serial_code: string; checked: boolean }[];
}

interface Team {
  team_id: number;
  ex_no: number;
  point: number;
  is_cleared: boolean;
}

interface Battery {
  battery_id: number;
  energy: number;
  is_cleared: boolean;
}

interface Order {
  id: number;
  point: number;
  patties: number[];
  is_cleared: boolean;
}

interface NeonNeko {
  id: number;
  point: number;
  is_cleared: boolean;
}

interface Basket {
  id: number;
  point: number;
  is_cleared: boolean;
}
