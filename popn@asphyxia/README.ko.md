# popn@asphyxia

[English](README.md)

플러그인 버전: **v4.6.0**

[목적]
pnm 기체의 카드 · 기록 · 설정을 내 서버에 보관할 수 있게 하는 Asphyxia CORE 플러그인입니다.
커뮤니티의 `popn@asphyxia` 플러그인에서 출발했고, 한 가지 목표로 고쳤습니다: 최신 버전인 High Cheers 가 사설 서버에서도 온라인일 때처럼 동작하고, 구버전도 같은 카드로 나란히 돌아가야 한다는 것입니다.
1. 카드 하나로 모든 버전: 기록이 버전 사이에 이어집니다.
2. 게임이 저장한 것은 게임이 기대하는 모양 그대로 돌려줍니다. 추측으로 채우지 않습니다.

[지원 버전]
- 19 Tune Street
- 20 fantasia
- Sunny Park
- Lapistoria
- éclale
- Usagi to Neko to Shōnen no Yume
- peace
- Kaimei riddles
- UniLab
- Jam&Fizz
- High Cheers

[필요한 것]
- High Cheers: Asphyxia CORE **v1.60b** 에서 시험했습니다.
- 구버전: CORE **v1.31** 이상.
- CORE **v1.70b** 에서도 올라옵니다 (개발자 모드 `--dev` 포함).

[설치]
1. `popn@asphyxia` 폴더를 Asphyxia CORE 의 `plugins` 폴더에 복사합니다.
2. CORE 를 켭니다. 플러그인 설정이 WebUI 에 나타납니다.
3. 게임의 서버 주소를 평소처럼 맞춥니다.

[설정]
| 설정 | 하는 일 |
|---|---|
| Score sharing | 내 기록을 버전끼리 공유합니다. 라이벌은 항상 지금 플레이하는 버전의 기록만 보입니다. |
| Unlock all songs | 강제 해금 (Tune Street 타운 모드 곡, Lapistoria 이후). High Cheers 에서는 게임이 잠가 두는 라이선스 곡도 같이 엽니다. |
| Sunny Park event | Sunny Park 에서 돌릴 이벤트. |
| Game Data Directory | High Cheers 게임 폴더. WebUI 의 Asset Update 와 Custom IFS Builder 에만 필요합니다. |
| Cardless login (High Cheers) | 엔트리 화면에 2D 코드를 띄웁니다 (아래 참고). |
| Cardless login address | 자동으로 잡힌 주소가 틀릴 때, 휴대폰이 열어야 할 주소. |
| Option screen tutorial (High Cheers) | 첫 플레이만 / 항상 / 안 함. |
| PLAY SHARE (High Cheers) | 결과 화면에 PLAY SHARE 버튼을 띄웁니다. |

[High Cheers]
- Jam&Fizz 에서의 이전: 한 번만 묻고, 이미 있는 High Cheers 진행 위에는 덮어쓰지 않습니다. 기록과 곡별 옵션은 넘어오고, 팝픈 클래스는 넘어오지 않습니다 (게임이 초기화합니다).
- 채보마다 기록 두 가지를 보냅니다: BEST (전 버전) 와 VER BEST (High Cheers 만). 채보 4~6 은 High Cheers 기록에서만 옵니다.
- 곡별 EX 게이지 · 클리어 레벨, 시리얼 코드 상태, NAVI 군 데이터는 게임이 한 번 저장한 뒤부터 유지됩니다.
- 이벤트 단계는 마지막 상태로 보냅니다.
- 인기 캐릭터와 많이 플레이한 곡은 이 서버의 카드들로 집계합니다.
- 코스 결과 (`write_course`, `update_ranking`) 에는 이 서버의 순위로 답합니다.
- 새 카드는 게임의 기본값으로 시작합니다 (캐릭터 · 곡 미선택, 레인 밝기 100, 키 빔 100).
- LONG POP 을 끈 클리어 (메달 12) 는 EASY 클리어와 일반 클리어 사이로 치고, 구버전에서는 EASY 클리어로 보입니다.

[카드리스 로그인]
`Cardless login` 을 켜면 High Cheers 엔트리 화면에 2D 코드가 나옵니다. 같은 네트워크의 휴대폰 카메라로 열어 프로필을 고르면, 그 프로필에 등록된 카드로 기체가 로그인합니다. PIN 은 그대로 기체에서 입력합니다.
- 휴대폰에서 WebUI 에 닿아야 합니다: `config.ini` 의 `bind` 를 서버의 랜 주소나 `0.0.0.0` 으로 둡니다.
- 코드의 주소가 틀리면 `Cardless login address` 에 직접 적습니다. 예: `http://192.168.0.4:8083`.
- 카드가 이미 있는 프로필만 고를 수 있습니다. 먼저 카드로 한 번 로그인하세요.
- 실제 기체에서는 아직 확인하지 못했습니다.

[PLAY SHARE]
`PLAY SHARE` 를 켜면 결과 화면에 PLAY SHARE 버튼이 나옵니다. 공유한 결과는 WebUI 프로필 페이지의 "play share" 탭에 내려받을 수 있는 카드 (1200 x 800) 로 남습니다. 공식 그림과 같은 배치입니다: 카드 이름, 클리어 문구, 채보와 레벨, 곡 배너, 랭크, 게이지, 점수, 판정, 옵션. 카드에 쓰는 그림은 Asset Update 가 준비합니다.

[WebUI]
- Play data: 버전별 기록과 메달.
- Play options: 프로필 옵션을 게임의 옵션 화면처럼 묶어 보여 주고, 채보별로 저장된 옵션을 채보 하나씩 고치거나 지울 수 있습니다. 카드가 플레이 중일 때 바꾼 값도 크레딧이 끝날 때 유지됩니다.
- Option Defaults: 카드가 한 번도 저장하지 않은 옵션의 서버 전체 기본값.
- Customization: 꾸미기, 터치 테마, 플레이 커스터마이즈.
- Asset Update: 곡 · 캐릭터 목록과 그림을 게임 폴더 (`Game Data Directory`) 에서 직접 읽습니다. 뒤에서 돌고, 그동안에도 서버는 계속 응답합니다. 곡 배너만 약 2,150 장 (206 MB) 입니다.
- Custom IFS Builder: 내 그림을 잘라 터치 패널 · 레인 커버 아카이브를 만듭니다. Python 이나 다른 도구가 필요 없습니다. 원래의 슬롯 0001 아카이브를 게임 파일 옆에 `.asphyxia-original` 로 보관합니다. 게임 데이터를 업데이트하기 전에 원본으로 되돌리세요. 기록해 둔 상태와 다른 파일은 플러그인이 바꾸지 않습니다.

[구버전]
- Tune Street: 타운 모드와 커스터마이즈 저장. Net Taisen 은 CPU 상대만 됩니다.
- Usaneko, peace, Kaimei riddles: Omnimix 곡 (id 3000 이상), 데일리 미션.
- Tune Street ~ UniLab: 플레이 횟수, 코스 기록, 데일리 미션, 수수께끼, NAVI 군, 이전 처리를 bemaniutils 와 대조해 고쳤습니다.
- 플러그인 v1.x 데이터는 자동으로 변환됩니다.

[들어 있지 않은 것]
- 기체끼리의 대전.
- High Cheers 위클리 랭킹.
- Tune Street 의 라이벌.
- 일부 통계.

[확인하지 못한 것]
- 실제 기체에서의 카드리스 로그인.
- 이 플러그인은 게임이 보내는 요청과 게임 쪽 코드를 보고 만들었습니다. 모든 버전의 모든 화면을 실기에서 끝까지 돌려 본 것은 아닙니다.
