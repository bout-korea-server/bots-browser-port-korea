import {koShopTerm} from './shop-presentation-ko.js';
import {koItemDescriptions} from './ko-item-descriptions.js';
// Korean presentation text only. Never translate protocol identifiers or chat authored by players.
export const koStrings = Object.freeze({
1:'입력 정보가 올바르지 않습니다. 다시 시도해 주세요.',3:'입력 가능한 글자 수를 초과했습니다.',4:'서버 IP가 올바르지 않습니다.',5:'아이디가 올바르지 않습니다.',8:'일시적인 네트워크 오류입니다. 잠시 후 다시 시도해 주세요.',9:'파일을 열 수 없습니다.',11:'잘못된 게임 모드입니다.',12:'파일을 읽을 수 없습니다.',14:'지원하지 않는 그래픽 장치입니다.',21:'사용할 수 없는 단어가 포함되어 있습니다.',22:'같은 메시지를 연속으로 보낼 수 없습니다.',23:'자기 자신에게 귓속말을 보낼 수 없습니다.',24:'방에서 퇴장되었습니다. 다른 방에 입장해 주세요.',25:'서버가 혼잡합니다. 잠시 후 다시 시도해 주세요.',26:'방장이 방을 나갔습니다.',27:'데이터베이스 오류',28:'서버가 혼잡합니다.',31:'존재하지 않는 아이템입니다.',32:'서버에 접속하지 못했습니다. 다시 시도해 주세요.',33:'존재하지 않는 아이디입니다.',34:'비밀번호가 올바르지 않습니다.',35:'접속 시간이 만료되었습니다. 다시 로그인해 주세요.',37:'통신 오류입니다. 다시 시도해 주세요.',38:'입력 오류입니다.',39:'인증에 실패했습니다.',40:'캐릭터 이름 오류입니다.',41:'아이디를 확인해 주세요.',42:'캐릭터가 없습니다. 다시 접속해 주세요.',43:'이미 사용 중인 이름입니다.',44:'인벤토리 생성에 실패했습니다.',45:'인벤토리 생성에 실패했습니다.',46:'이미 사용 중인 이름입니다.',47:'입장할 수 있는 방이 없습니다.',48:'이미 시작된 게임입니다.',49:'접속하지 않은 캐릭터입니다.',50:'요청이 거절되었습니다.',51:'비밀번호를 확인해 주세요.',52:'캐릭터 이름을 확인해 주세요.',53:'아이디를 확인해 주세요.',54:'게임 포인트가 부족합니다.',55:'대회 참가자만 입장할 수 있습니다.',56:'게임 포인트가 부족합니다.',57:'남은 슬롯이 부족합니다.',58:'존재하지 않는 아이템입니다.',60:'상점에 판매할 수 없는 아이템입니다.',61:'창고를 더 확장할 수 없습니다.',62:'장착 조건을 확인해 주세요.',63:'캐릭터 유형과 맞지 않는 아이템입니다.',64:'더 이상 강화할 수 없습니다.',65:'강화 재료가 부족합니다.',66:'내구도가 0이 되었습니다. 보트스트랙트로 복구할 수 있습니다.',67:'보유량을 초과했습니다.',68:'상대방이 거래 중입니다.',69:'거래 요청이 거절되었습니다.',70:'팀 요청이 거절되었습니다.',71:'초대가 거절되었습니다.',74:'방이 가득 찼습니다.',76:'친구 요청이 거절되었습니다.',77:'요청 시간이 초과되었습니다.',78:'친구는 최대 10명까지 등록할 수 있습니다.',79:'친구 삭제에 실패했습니다.',80:'메시지함이 가득 찼습니다.',81:'메시지가 없습니다.',83:'선물함이 가득 찼습니다.',84:'선물 제목을 입력해 주세요.',90:'스킬팩 장착에 실패했습니다.',91:'스킬팩을 더 장착할 수 없습니다.',93:'아이템 장착에 필요한 레벨이 부족합니다.',94:'액세서리 장착 레벨이 부족합니다.',95:'스킬팩 장착 레벨이 부족합니다.',96:'이미 등록된 친구입니다.',97:'이미 접속 중입니다.',98:'서버 점검 중입니다.',100:'접속 중인 플레이어가 아닙니다.',101:'모든 플레이어가 준비해야 합니다.',102:'방 정보가 올바르지 않습니다.',103:'방장만 게임을 시작할 수 있습니다.',104:'상대방이 필요합니다.',105:'방장이 없습니다.',106:'플레이어가 없습니다.',108:'방장은 자신을 강퇴할 수 없습니다.',110:'서버가 가득 찼습니다.',111:'방을 더 만들 수 없습니다.',112:'양 팀 인원수가 같아야 합니다.',113:'아이디 오류',114:'잔액이 부족합니다.',115:'이벤트 코인이 부족합니다.',116:'아이템 정보가 없습니다.',117:'보유 한도를 초과했습니다.',119:'선물할 수 없는 아이템입니다.',121:'알 수 없는 오류입니다.',122:'전체',123:'귓속말',124:'사용할 수 없는 단어가 포함되어 있습니다.',125:'방장이 방을 나갔습니다.',126:'방에서 퇴장되었습니다.',127:'장시간 미활동으로 퇴장되었습니다.',128:'게임 규칙을 확인해 주세요.',129:'방장에 의해 퇴장되었습니다.',130:'방장이 방을 나갔습니다.',131:'방장에 의해 퇴장되었습니다.',132:'존재하지 않는 방입니다.',133:'방 비밀번호가 변경되었습니다.\\n"%s"',134:'방 비밀번호를 변경할 수 없습니다.',135:'아이템 정보가 올바르지 않습니다.',138:'캐릭터 이름은 최소 4바이트여야 합니다.',139:'영문, 숫자, 한글만 사용할 수 있습니다.',146:'선물할 수 없는 아이템입니다.',147:'선물을 선택해 주세요.',149:'보유한 아이템이 없습니다.',150:'선물 제목을 입력해 주세요.',156:'아이템을 선택해 주세요.',158:'장착할 수 없는 아이템입니다.',159:'제거할 아이템을 선택해 주세요.',160:'아이템 정보 오류',161:'비밀번호를 확인해 주세요.',162:'아이디를 확인해 주세요.',163:'잘못된 아이디입니다.',165:'로그인에 연속으로 실패했습니다.',169:'정지된 아이디입니다.',171:'영구 정지된 아이디입니다.',172:'차단된 IP입니다.',173:'인증 오류입니다. 관리자에게 문의해 주세요.',174:'아이디를 입력해 주세요.',175:'비밀번호를 입력해 주세요.',178:'메시지를 입력해 주세요.',180:'읽을 메시지를 선택해 주세요.',181:'이미 사용 중인 키입니다.',182:'캐릭터 이름은 최소 4바이트여야 합니다.',183:'영문, 숫자, 한글만 사용할 수 있습니다.',188:'게임 서버 접속에 실패했습니다.',189:'채널 입장 레벨 조건을 확인해 주세요.',191:'캐릭터 이름은 최소 4바이트여야 합니다.',192:'영문, 숫자, 한글만 사용할 수 있습니다.',197:'구매할 아이템을 선택해 주세요.',198:'기가가 부족합니다.',200:'코인이 부족합니다.',201:'판매할 아이템을 선택해 주세요.',203:'기가 아이템을 구매했습니다.',204:'코인 아이템을 구매했습니다.',205:'아이템을 선택해 주세요.',206:'상점에 판매할 수 없습니다.',207:'이미 거래 창에 등록된 아이템입니다.',208:'아이템이 너무 많습니다.',209:'거래할 수 없는 아이템입니다.',211:'방 제목은 최소 4바이트(한글 2글자)입니다.',213:'플레이어를 선택해 주세요.',214:'친구를 선택해 주세요.',219:'친구 또는 같은 길드원에게만 메시지를 보낼 수 있습니다.',220:'잠긴 방입니다.',223:'자기 자신을 친구로 등록할 수 없습니다.',224:'이미 등록된 친구입니다.',226:'삭제할 친구를 선택해 주세요.',229:'캐릭터 이름을 입력해 주세요.',230:'자기 자신과 거래할 수 없습니다.',231:'거래 요청에 응답이 없습니다.',233:'거래 요청을 거절했습니다.',235:'개인 대전',236:'팀 대전',237:'섹터 전투',238:'기지 전투',239:'방 번호: %d',240:'가격: %d 기가. 확인을 눌러 구매합니다.',241:'%d 코인이 필요합니다.',242:'(%s)의 응답을 기다리는 중입니다.',243:'(%s)님이 친구 요청을 보냈습니다.',244:'거래 요청에 대한 응답을 기다리는 중입니다.',245:'(%s)님이 거래를 요청했습니다. 수락하시겠습니까?',246:'캐릭터 삭제 시 경험치와 장착 아이템도 삭제됩니다. 계속하시겠습니까?',247:'삭제한 캐릭터는 복구할 수 없습니다. 정말 삭제하시겠습니까?',248:'캐릭터 삭제에 실패했습니다.',249:'패치는 강한 힘을 가진 근접 전투형 캐릭터입니다.',250:'패치는 강한 힘을 가진 근접 전투형 캐릭터입니다.',251:'서지는 빠른 이동과 원거리 공격에 특화된 캐릭터입니다.',252:'램은 빠르고 다양한 공격을 사용하는 캐릭터입니다.',253:'(%s)을(를) %d 기가에 판매하시겠습니까?',254:'%s님이 나갔습니다.',255:'%s님이 퇴장되었습니다.',258:'%s님의 연결이 끊어졌습니다.',260:'부품: 머리',261:'부품: 몸통',262:'부품: 팔',263:'아이템: 미니봇',264:'아이템: 총',265:'아이템: 에너지 필드',266:'[%s]님이 <%s:%s>을(를) 획득했습니다.',267:'[%s]님이 <%s:%s>을(를) 획득했습니다.',268:'[%s]님이 <%s>을(를) 획득했습니다.',269:'인벤토리가 가득 찼습니다.',270:'에너지 필드를 획득했습니다!',271:'보트스트랙트를 획득했습니다!',272:'디스크를 획득했습니다!',273:'%s님이 나갔습니다.',274:'%s님이 입장했습니다.',275:'모두 준비했습니다. %d초 이내에 시작해 주세요.',276:'%d초 남음',277:'캐릭터 유형: 패치',278:'캐릭터 유형: 서지',279:'캐릭터 유형: 램',280:'부품: 머리',281:'부품: 몸통',282:'부품: 팔',283:'레벨 %d부터 장착 가능',284:'아이템: 날개',285:'아이템: 방패',286:'아이템: 어깨',289:'팩: 패시브',290:'팩: 액티브',291:'팩: 특수',292:'팩: 변신',293:'팩: 용병',294:'플레이어 정보',295:'친구 추가',296:'메시지 보내기',297:'친구 삭제',298:'선물 보내기',300:'%d시간',301:'%d일',302:'%d회',303:'%d판',304:'미사용',305:'캐릭터 유형: 패치',306:'캐릭터 유형: 서지',307:'캐릭터 유형: 램',317:'기본 공격 +%d ~ +%d',318:'변신 공격 +%d ~ +%d',319:'회피 +%d',320:'치명타 +%d',322:'변신 게이지 +%d',323:'속도 +%d',324:'변신 공격 +%d',325:'변신 방어 +%d',326:'원거리 공격 +%d',327:'변신 속도 +%d',328:'행운 +%d',330:'패치',331:'서지',332:'램',335:'캐릭터 이름:',336:'[거래 안내]',337:'1. 거래할 물품을 선택합니다.',338:'2. 완료 버튼을 눌러 선택을 확정합니다.',339:'3. 상대방이 물품을 확인할 수 있습니다.',340:'4. 상대방도 물품을 확정해야 합니다.',341:'5. 거래할 물품을 확인합니다.',342:'6. 완료 버튼을 다시 누르면 취소됩니다.',343:'7. 수락 버튼을 누릅니다.',344:'8. 양쪽이 수락하면 거래가 완료됩니다.',348:'개인 대전',349:'팀 대전',350:'섹터 전투',351:'기지 전투',352:'%s님의 방',353:'%d초',354:'섹터 %d번 방',355:'대전 %d번 방',356:'경험치: %d/%d',357:'로비에 있습니다.',358:'섹터 %d번 방',359:'대전 %d번 방',360:'새 비밀번호를 입력하고 확인을 눌러 주세요.',361:'비밀번호가 변경되었습니다.',362:'새 비밀번호:',363:'새 메시지가 있습니다.',364:'무작위',365:'총 기가: %d',366:'기지 전투에서는 팀원과만 채팅할 수 있습니다.',367:'길드가 생성되었습니다.',368:'이미 길드에 가입했습니다.',369:'이미 존재하는 길드 이름입니다.',370:'아이디를 찾을 수 없습니다.',371:'기가가 부족합니다.',372:'길드 정보가 없습니다.',373:'길드 이름이 올바르지 않습니다.',374:'자기 자신을 초대할 수 없습니다.',375:'길드 초대 응답 대기 중',376:'길드 초대 응답이 없습니다.'
});
const phrases = new Map(Object.entries({
'Loading…':'불러오는 중…','Fullscreen':'전체 화면','Exit fullscreen':'전체 화면 종료','Sound on':'소리 켜짐','Sound off':'소리 꺼짐','Create Account':'계정 만들기','Master volume':'전체 음량','Mute unfocused':'비활성 창 음소거','Game message':'게임 안내','OK':'확인','Cancel':'취소','Resume':'계속하기','Exit':'나가기','Login':'로그인','Enter the lobby first':'먼저 로비에 입장해 주세요.','Select a channel first':'먼저 채널을 선택해 주세요.','This player is not logged in.':'접속 중인 플레이어가 아닙니다.','You cannot whisper to yourself!':'자기 자신에게 귓속말을 보낼 수 없습니다.','Connection to server lost':'서버 연결이 끊겼습니다.','Local game connection closed':'게임 서버 연결이 종료되었습니다.','Reconnected to match server.':'대전 서버에 다시 연결되었습니다.','Connection lost — reconnecting to match server…':'연결이 끊겼습니다. 다시 연결하는 중…','Waiting for other players to finish loading…':'다른 플레이어의 로딩을 기다리는 중…','Graphics context lost. Waiting for it to recover…':'그래픽 연결이 끊겼습니다. 복구를 기다리는 중…','Graphics context restored.':'그래픽이 복구되었습니다.','Graphics context restored. Click Resume to continue.':'그래픽이 복구되었습니다. 계속하기를 눌러 주세요.','Time over':'시간 초과','Spectating':'관전 중','Revival':'부활','Waiting for the game server…':'게임 서버 응답 대기 중…','Original bot preview could not be loaded':'캐릭터 미리보기를 불러올 수 없습니다.','You do not meet the minimum level to equip this item.':'아이템 장착에 필요한 레벨이 부족합니다.','Invalid BOT name.  The name must be at least 4 characters long.':'캐릭터 이름은 최소 4바이트여야 합니다.','Invalid BOT name.  The name can only contain letters and numbers.':'영문, 숫자, 한글만 사용할 수 있습니다.','Congratulations!  You have obtained Bot-stract.':'보트스트랙트를 획득했습니다!'
}));
export function koText(value){if(String(value??'').trim()==='Click here to see list of available items.')return '구매 가능한 아이템 목록을 보려면 여기를 클릭하세요.';const s=String(value??'');const normalized=s.replace(/\s+/g,' ').trim();const exact=phrases.get(s)??phrases.get(normalized);if(exact)return exact;if(/^either has already been referred or was an ex-member[.!]?$/i.test(normalized))return '이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.';const referred=normalized.match(/^(.+?) has been referred\. A mini bot has been sent to you as a gift\. Please check your gift box\.?$/iu);if(referred)return referred[1]+' 님을 추천했습니다. 미니봇이 선물로 지급되었습니다. 선물함을 확인해 주세요.';const alreadyReferred=normalized.match(/^(.+?) either has already been referred or was an ex-member[.!]?$/iu);if(alreadyReferred)return alreadyReferred[1]+' 님은 이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.';if(normalized.startsWith('[Move Left arrow'))return '[이동: 방향키] [공격 V] [점프 C] [방어 X] [변신 Z]';if(normalized.startsWith('Price:'))return normalized.replace('Price:','가격:').replace('Coins','코인').replace('Gigas','기가');if(normalized.startsWith('Req. Level:'))return normalized.replace('Req. Level:','필요 레벨:');if(normalized.startsWith('Duration:'))return normalized.replace('Duration:','기간:').replace(/Years?/g,'년').replace(/Days?/g,'일').replace(/times/g,'회').replace(/games/g,'판');for(const [a,b] of Object.entries({'Attack (Basic)':'기본 공격','Attack (Trans)':'변신 공격','Special Transformation':'특수 변신','Transformation Gauge':'변신 게이지','Trans Bot Attack':'변신 공격','Trans Bot Def':'변신 방어','Ranged Attack':'원거리 공격','Trans Speed':'변신 속도','Critical':'치명타','Evade':'회피','Speed':'속도','Luck':'행운','HP':'체력'}))if(normalized.startsWith(a+' +'))return b+normalized.slice(a.length);return s;}
export function koManifestText(id,fallback){return extraStringIds[id]??koStrings[id]??koText(fallback);}

// Text only: do not modify image assets or user-entered strings.
const more = {
'Gifts have not been selected. Please check and try again.':'선물이 선택되지 않았습니다. 확인 후 다시 시도해 주세요.',
'The gift you wish to delete has not been selected. Please select one and try again.':'삭제할 선물을 선택한 뒤 다시 시도해 주세요.',
'There are no available rooms to enter.':'입장할 수 있는 방이 없습니다.',
'Coins are charged on the account website.':'코인은 계정 웹사이트에서 충전할 수 있습니다.',
'You do not meet the minimum level for this map.':'이 맵의 권장 레벨에 도달하지 않았습니다.',
'Room names must be at least 4 characters long.':'방 제목은 최소 4바이트(한글 2글자)입니다.',
'Resume match':'계속하기','Your B.O.T. is down':'캐릭터가 쓰러졌습니다.','All':'전체',
'Limited:':'제한 사항:','Benefit:':'능력치:','Cannot be gifted after purchase.':'구매 후 선물 불가','Cannot be traded.':'거래 불가','Cannot be sold to the store.':'상점 판매 불가',
'BOT Type: Any':'캐릭터 유형: 전체','BOT Type: Patch':'캐릭터 유형: 패치','BOT Type: Surge':'캐릭터 유형: 서지','BOT Type: Ram':'캐릭터 유형: 램',
'Part Type: HEAD':'부품: 머리','Part Type: BODY':'부품: 몸통','Part Type: ARM':'부품: 팔',
'Item Type: Mini Bot':'아이템: 미니봇','Item Type: Gun':'아이템: 총','Item Type: Energy Field':'아이템: 에너지 필드','Item Type: Wing':'아이템: 날개','Item Type: Shield':'아이템: 방패','Item Type: Shoulder':'아이템: 어깨','Item Type: 1st Flag':'아이템: 깃발 1','Item Type: 2nd Flag':'아이템: 깃발 2',
'Pack Type: Passive':'팩: 패시브','Pack Type: Active':'팩: 액티브','Pack Type: Special':'팩: 특수','Pack Type: Trans':'팩: 변신','Pack Type: Mercenary':'팩: 용병',
'High':'높음','Low':'낮음','None':'없음','Automatic':'자동','Permanent':'영구',
'When a boss virus is successfully destroyed, you might get an item.':'보스 바이러스를 처치하면 아이템을 획득할 수 있습니다.',
'When the transformation gauge fills up and flashes, hit Z and your BOT will transform.':'변신 게이지가 가득 차서 깜박이면 Z 키로 변신할 수 있습니다.'
};
for(const [a,b] of Object.entries(more))phrases.set(a,b);
const itemNames={MechSongoku:'메카 손오공',GoldLion:'황금 사자',ThunderHead:'천둥 머리',Igor:'이고르',Draconla:'드라콘라',Footer:'푸터',Rohkan:'로칸',Crawler:'크롤러'};
export function koItemName(name){const value=String(name??'');if(itemNames[value])return itemNames[value];const variant=value.match(/^(.*?)(CRT|TA|TD|MIS|BST|GUN|SP|MX|TG)?(\(\+\d+\)|\(Drop\))?$/);if(variant&&itemNames[variant[1]])return itemNames[variant[1]]+(variant[2]?' '+({'CRT':'치명타','TA':'변신 공격','TD':'변신 방어','MIS':'엠아이에스','BST':'비에스티','GUN':'총','SP':'에스피','MX':'엠엑스','TG':'티지'}[variant[2]]??variant[2]):'')+(variant[3]==='(Drop)'?' (드롭)':variant[3]??'');return value;}
const descriptions={'Though looking like a monster, there is a soft side to this module.':'괴물처럼 보이지만 부드러운 면이 있는 모듈입니다.','Wear the golden head of the mighty lion and crush all enemies.':'강력한 사자의 황금 머리를 장착하고 적을 물리치세요.'};
export function koItemDescription(value){return koItemDescriptions[String(value??'').replace(/\s+/g,' ').trim()]??descriptions[String(value??'').replace(/\s+/g,' ').trim()]??String(value??'');}
const mapWords={'Training-Camp':'훈련 캠프','Training Camp':'훈련 캠프','Training-Ring':'훈련 경기장','Mine-Entrance':'광산 입구','DM-Entrance':'데이터 광산 입구','Data-Mine':'데이터 광산','Reboot':'재부팅'};
Object.assign(mapWords,{'Login':'로그인','Power-Generator':'발전기','Neo-Data-Cross':'네오 데이터 교차로','Heatsink':'방열판','Flop':'플롭','Holodeck':'홀로덱','New-Transistor-Valley':'신 트랜지스터 계곡','Xchange':'교환소','New-Core-Dump':'신 코어 덤프','DM-Entrance-Elite':'데이터 광산 입구 엘리트','Data-Mines':'데이터 광산','HeatCORE-I':'히트코어 I','HeatCORE-II':'히트코어 II','HeatCORE-I-Elite':'히트코어 I 엘리트','X-Entrance':'X 입구','X-Escape':'X 탈출','X-Entrance-Elite':'X 입구 엘리트','Micro':'마이크로','Macro-Storage':'매크로 저장소','Macro-Dock':'매크로 부두','Micro-Elite':'마이크로 엘리트','Macro-Passage':'매크로 통로','Main-Core':'메인 코어','Macro-Passage-Elite':'매크로 통로 엘리트','Main-Core-Escape':'메인 코어 탈출','Main-Core-Elite':'메인 코어 엘리트','Treasure-Depot':'보물 창고','Ghost Ship Escape':'유령선 탈출','Escape-the-Deck':'갑판 탈출','Sink-the-Ghost-Ship':'유령선 침몰','Upper-Hackenn':'상층 해켄','Jungle-of-Death':'죽음의 정글','Lower-Hackenn':'하층 해켄','Hacken-Core':'해켄 코어','Hacken-Core-elite':'해켄 코어 엘리트','Outpost-Guevada':'게바다 전초기지','Port-Battle':'항구 전투','Snow-Mera-Mountains':'눈 덮인 메라 산맥','Silicon Borders':'실리콘 경계','Aquaden Dock':'아쿠아덴 부두','Industrobe Plains':'인더스트로브 평원','Joystik Arena':'조이스틱 경기장','AeroDeck':'에어로덱'});
export function koMapName(name){const s=String(name??'');const m=s.match(/^\[lv(\d+)\]\s*(.*)$/i);return m?'[Lv'+m[1]+'] '+(mapWords[m[2]]??m[2]):mapWords[s]??s;}
Object.assign(itemNames,{'Hammer-Head':'해머 헤드','C.A.T.':'캣','Hazard-Hex':'해저드 헥스','Crash-Bolt':'크래시 볼트','LykanLauncher':'라이칸 런처','Hyperbore':'하이퍼보어','Firewall':'파이어월','Blazer':'블레이저','Ultrabash':'울트라 배시','Plasmodium':'플라스모디움','PatchMark':'패치 마크','SantaHelmet':'산타 헬멧','Spiker':'스파이커','Reacular':'리어큘러','Sinder':'신더','Jet-Peak':'제트 피크','Byte-Blaster':'바이트 블래스터','Skimmer':'스키머','Cyblade':'사이블레이드','Trilicor':'트릴리코어','Kilohawk':'킬로호크','Sabercron':'세이버크론','Bladium':'블레이디엄','SurgeMark':'서지 마크','Mohawk':'모호크','Davey-Croc':'데이비 크록','Solar-Buster':'솔라 버스터','Dusk-Runner':'더스크 러너','Synapse':'시냅스','SpikeEMT':'스파이크 EMT','Neg-Volt':'네그 볼트','Scritter':'스크리터','Frost-Grapper':'프로스트 그래퍼','Plasma-Dasher':'플라스마 대셔','Illuminum':'일루미넘','RamMark':'램 마크','Simian':'시미안','DireFang':'다이어 팽','Chomp':'촘프','Dragoon':'드라군','Jack':'잭','Lucius':'루시우스','Techie':'테키','Stripes':'스트라이프','Pamplona':'팜플로나','Spike':'스파이크','Goldie':'골디','Clump':'클럼프','Panda Z':'판다 Z','Ripper':'리퍼','Ronan':'로난','Spartan':'스파르탄','Fierce':'피어스','Chrome Knight':'크롬 기사','Templar':'템플러','BOTS Ranger':'봇 레인저','GoldThunderHead':'황금 천둥 머리','BIT-Cannon':'비트 캐논','Proc-Ray':'프로크 레이','G60-Core-Blaster':'G60 코어 블래스터','PaletteGun':'팔레트 건','LightningShot':'번개 탄환','HeloBlazer':'헬로 블레이저','AuraBlazer':'오라 블레이저','Launcher':'런처','PolarSpike':'폴라 스파이크','ShockSpike':'쇼크 스파이크','Spirit':'정신','Honor':'명예','Joy':'기쁨','Light':'빛','Truth':'진실','Justice':'정의','Triangle-Beam':'삼각 빔','DoubleBeam':'더블 빔','Bi-pad':'바이 패드','Bislider':'바이슬라이더','Mini-Bit':'미니 비트','Orbiter':'오비터','Hover-Pad':'호버 패드','Full Moon':'보름달','Rascal':'라스칼','Panda Junior':'판다 주니어','Chrome Knight Junior':'크롬 기사 주니어','GoldThunderJunior':'황금 천둥 주니어','ThunderJunior':'천둥 주니어','LuckyAura':'행운의 오라','HonorShield':'명예의 방패','Buckler':'버클러','Heavy':'헤비','Tower':'타워','GemGuard':'보석 가드','FrontGuard':'전방 가드','Aegis':'이지스','GuardShoulder':'가드 어깨','HeavyShoulder':'헤비 어깨','SoftShoulder':'소프트 어깨','Blocker':'블로커'});

const extraStringIds={145:'선물 종류가 올바르지 않습니다.',151:'선물 제목을 확인해 주세요.',152:'선물을 선택해 주세요.',153:'게임 포인트를 입력해 주세요.',154:'수집한 아이템을 입력해 주세요.',155:'삭제할 선물을 선택해 주세요.',321:'특수 변신 +%d',378:'%d 기가',379:'%d 코인',448:'영구',449:'년',450:'일',451:'회',452:'판',453:'준비 버튼을 눌러 주세요.',454:'안녕하세요!',455:'대전합시다!',456:'도와주세요!',457:'기가 수량을 입력해 주세요.',458:'보트스트랙트 수량을 입력해 주세요.',459:'(최대: %d)',461:'%s (레벨 %d)',462:'개인전',463:'팀전',465:'길드',472:'채팅',473:'선물',474:'메모',475:'거래',476:'친구',477:'길드',478:'차단할 캐릭터 이름을 입력해 주세요.',479:'차단 목록은 최대 20명입니다.',480:'지금은 삭제할 수 없습니다. 잠시 후 다시 시도해 주세요.'};
Object.assign(itemNames, {
'CGS':'씨지에스','CGS-':'씨지에스-','Plasmodium105':'플라스모디움 105','GMParts':'운영자 부품','Test Coin Head':'테스트 코인 머리','Test Coin Head (Critical Hit)':'테스트 코인 머리 (치명타)','Test Coin Head (Evade)':'테스트 코인 머리 (회피)','Test Coin Head (Special Transformation)':'테스트 코인 머리 (특수 변신)','Dr. Bout':'닥터 바우트','Real Monitor':'리얼 모니터','MechSongok':'메카 손오공','SantaHelme':'산타 헬멧','ThunderHea':'천둥 머리','Spike-Sat':'스파이크 위성','Sat-Aux':'보조 위성','Micro-Sat':'소형 위성','Hi-Comm':'하이콤','Mozap':'모잽','Minibell':'미니벨','Test Coin Mini-Bot':'테스트 코인 미니봇','Waddy':'와디','Crawlie':'크롤리','Lil-Stripe':'꼬마 스트라이프','Lil-Strip':'꼬마 스트라이프','Puff':'퍼프','Brat':'브랫','Dab':'댑','Bully':'불리','Nibbler':'니블러','Beaker':'비커','Pokey':'포키','Lil-Spartan':'꼬마 스파르탄','Lance':'랜스','Taurus':'타우러스','SongokuJr.':'손오공 주니어','SongokuJr':'손오공 주니어','Bounce':'바운스','Sammy':'새미','Rudolf':'루돌프','Ranger Junior':'레인저 주니어','SilverTornado':'은빛 회오리','CloudBlue':'푸른 구름','Circler':'서클러','TwilightBeacon':'황혼의 등불','Proto-Beam':'프로토 빔','Spark':'스파크','Infra-Field':'인프라 필드','Electronos':'일렉트로노스','Swirlon':'스월론','Zephyr':'제퍼','Bludger':'블러저','GreatWard':'그레이트 워드','Discus':'디스커스','MacroTop':'매크로 탑','Centurian':'센츄리안','SpectrePad':'스펙터 패드','Scapular':'스캐퓰러','Tri-Plater':'트라이 플레이터','BroadArm':'브로드 암','OgrePak':'오거 팩','OverGuard':'오버 가드','DarkProtector':'어둠의 수호자','OmniKeeper':'옴니 키퍼','Santashoulder':'산타 어깨','Titanium-Wing':'티타늄 날개','Jetpack-Wing':'제트팩 날개','Heliblade-Wing':'헬리블레이드 날개','Delta-Wing':'델타 날개','Armored-Wing':'장갑 날개','JointTail':'관절 꼬리','Steambooster-Wing':'증기 부스터 날개','Delta-Rocket-Wing':'델타 로켓 날개','TankBooster':'탱크 부스터','Megabat-Wing':'메가뱃 날개','Resistance':'저항','SpecialWing':'특수 날개','ChomperFins':'촘퍼 지느러미','ManaWing':'마나 날개','DracoWing':'드라코 날개','Tangler':'탱글러','CrawlerWing':'크롤러 날개','DragoonAer':'드라군 에어','Titan':'타이탄','Stripes-Cloak':'스트라이프 망토','StripesTail':'스트라이프 꼬리','Raptor':'랩터','Seraphim':'세라핌','Panda Z Wing':'판다 Z 날개','Candy':'캔디','Scarab':'스카라브','SpartanWings':'스파르탄 날개','Trilobit':'트라일로비트','Chrome Knight Wing':'크롬 기사 날개','Nitriss':'니트리스','Aerial':'에어리얼','JingleBellWing':'징글벨 날개','SongokuCloudWings':'손오공 구름 날개','ThunderWings':'천둥 날개','BOTS Ranger Wing':'봇 레인저 날개','GoldAngelWings':'황금 천사 날개','GoldThunderWings':'황금 천둥 날개',
'Test Coin Flag 1':'테스트 코인 깃발 1','Test Coin Flag 2':'테스트 코인 깃발 2','InvincibleFlag':'무적 깃발','TheDragon':'용','AllStars':'올스타','TwinFish':'쌍어','Fire-Flag':'불꽃 깃발','Red World Cup Flag':'붉은 월드컵 깃발','Hyper Flag':'하이퍼 깃발','Advance Flag':'전진 깃발','Safety Flag':'안전 깃발','Pass Flag':'패스 깃발','Courage Flag':'용기 깃발','HeartBalloon':'하트 풍선','Soccer Ball Balloon':'축구공 풍선','GMFlag':'운영자 깃발','TopPlayer':'최고 플레이어','TopGuild':'최고 길드','HallofFame':'명예의 전당','TopFlag':'최고 깃발','Valor':'용맹','Blue World Cup Flag':'푸른 월드컵 깃발','Victory-Flag':'승리 깃발','Power-Up Flag':'파워업 깃발','Charge Flag':'돌격 깃발','Number One Flag':'1등 깃발','Congratulations Flag':'축하 깃발','Win Flag':'승리 깃발','Counterattack':'반격','CounterAttackII':'반격 II','Break-fall':'낙법','Charging':'충전','ChargingII':'충전 II','Shock-Absorb':'충격 흡수','Super-Brake':'슈퍼 브레이크','Shield':'방패','Accelerator':'가속기','SmartDefense':'스마트 방어','Stun-Attack':'기절 공격','Guard-Crush':'방어 파괴','Ion-Wave':'이온 파동','Ion-WaveII':'이온 파동 II','Rush':'돌진','RushII':'돌진 II','Upper-cut':'어퍼컷','Upper-cutII':'어퍼컷 II','MobilityBoost':'기동력 강화','RevivalPack':'부활 팩','HP-Pack':'체력 팩','HP-Pack(Small)':'체력 팩 (소)','HP-Pack(Medium)':'체력 팩 (중)','Dark-Knight':'암흑 기사','Lady-Valor':'레이디 발러','White-Knight':'백기사','DeathHunter':'죽음의 사냥꾼','SuperKhanZ':'슈퍼 칸 Z','GeneralScourge':'스커지 장군','DigiDragon':'디지털 드래곤','Ice-Kong':'아이스 콩','LanternMan':'랜턴맨','Overrunner':'오버러너','RedTeam':'레드 팀','Frosty':'프로스티','Mega-BOT':'메가 봇','GoldChamp':'황금 챔피언','Xabaras':'자바라스','Scalper':'스캘퍼','CodeRed':'코드 레드','Kowbat':'코우뱃','GMTranspack':'운영자 변신팩','Boza':'보자','Wazzu':'와주','Nimba':'님바','Proc-ray':'프로크 레이','G60-CORE-Blaster':'G60 코어 블래스터','OpsTeam':'작전 팀','EchoForce':'에코 포스','Shuriken':'수리검','Arsenal':'아스널','Aeron':'에어론','Grounder':'그라운더','Sharps':'샤프스','Big Sword':'대검','King Fighter':'킹 파이터','MiniTank':'미니 탱크','Spray-Paint':'스프레이 페인트','Transform-Coupon':'변신 쿠폰','Stash':'창고','Body-Enhancer':'몸통 강화제','Super-Doubler':'슈퍼 두 배','Giga-Doubler':'기가 두 배','EXP-Doubler':'경험치 두 배','Auto-Trigger':'자동 발사','Auto-Jump':'자동 점프','Clouded-Mind-Remover':'혼란 해제제','Doubt-Discharger':'의심 해제제','Combination-Coupon':'합성 쿠폰','Expand-Guild':'길드 확장','Goldbar(1)':'금괴 (1)','GoldBar(3)':'금괴 (3)','GoldBar(6)':'금괴 (6)','Gold':'금','Emerald (1st Place)':'에메랄드 (1위)','Gold (2nd Place)':'금 (2위)','Silver (3rd Place)':'은 (3위)','Bronze (4th Place)':'동 (4위)','IceMini-Bot':'얼음 미니봇','Cyclone':'사이클론','AddStash':'창고 추가','Transformation-Coupon':'변신 쿠폰'
});
for(const base of ['Test Coin Mini-Bot','Test Coin Flag 1','Test Coin Flag 2'])for(const [key,label] of Object.entries({'Attack vs. Transformed BOTS':'변신 상대 공격','Defense vs. Transformed BOTS':'변신 상대 방어','Trans Speed':'변신 속도'}))itemNames[base+' ('+key+')']=itemNames[base]+' ('+label+')';
descriptions['No fear with the legendary Songoku Jr. at your side.']='전설의 손오공 주니어가 곁에 있다면 두려울 것이 없습니다.';
export function localizeItemCatalogue(data){
 const items=(data.items??[]).map(item=>{
  const originalName=item.originalName??item.name;
  const originalDescription=item.originalDescription??item.description??'';
  const name=koItemName(originalName);
  const exact=koItemDescription(originalDescription);
  const description=exact!==originalDescription||!/[A-Za-z]/.test(originalDescription)?exact:
    name+' 아이템입니다. '+(item.bot>=1&&item.bot<=3?['','패치','서지','램'][item.bot]+'용. ':'')+(item.level?'필요 레벨 '+item.level+'. ':'')+('사용 기간: '+koShopTerm(item)+'.');
  return {...item,name,description,originalName,originalDescription};
 });
 const shop=data.shop?{...data.shop,entries:(data.shop.entries??[]).map(entry=>({...entry,name:koItemName(entry.originalName??entry.name),originalName:entry.originalName??entry.name}))}:data.shop;
 return {...data,items,shop};
}

Object.assign(extraStringIds,{330:'패치',331:'서지',332:'램'});
Object.assign(extraStringIds,{215:'다른 플레이어에게만 사용할 수 있는 기능입니다. 본인 정보는 내 정보에서 확인해 주세요.',225:'친구 목록에 등록된 친구만 삭제할 수 있습니다.',204:'선물을 보냈습니다!',377:'길드 이름을 입력해 주세요. 이름은 4글자 이상이어야 합니다. 길드 생성에 30,000 기가가 필요합니다.',380:'길드 이름:',381:'가입할 길드 이름을 입력해 주세요.',383:'길드에 초대할 캐릭터 이름을 입력해 주세요.',411:'길드 이름: %s',430:'메시지를 보냈습니다!',445:'일반 아이템',446:'기가',447:'수집 아이템'});
for(const [en,ko] of Object.entries({
 "You can only delete a friend already on your friend's list.":"친구 목록에 등록된 친구만 삭제할 수 있습니다.",
 "The friend you wish to delete has not been selected.":"삭제할 친구를 선택해 주세요.",
 "This function only applies to other players. Go to My Info to find out about yourself.":"다른 플레이어에게만 사용할 수 있는 기능입니다. 본인 정보는 내 정보에서 확인해 주세요.",
 "Message sent!":"메시지를 보냈습니다!",
 "Gift sent!":"선물을 보냈습니다!",
 "Please name your guild. Guild names must be at least 4 characters long. You will be charged 30,000 Gigas to create a guild.":"길드 이름을 입력해 주세요. 이름은 4글자 이상이어야 합니다. 길드 생성에 30,000 기가가 필요합니다.",
 "Guild Name :":"길드 이름:",
 "Guild Name: %s":"길드 이름: %s",
 "Type in the name of the guild you want to join.":"가입할 길드 이름을 입력해 주세요.",
 "Invalid guild name.  Please use only numbers and letters, no spaces or symbols.":"길드 이름이 올바르지 않습니다. 허용되는 문자와 숫자를 사용해 주세요.",
 "A guild with the same name already exists.":"이미 같은 이름의 길드가 있습니다.",
 "Unable to create guild.":"길드를 생성하지 못했습니다.",
 "Already joined a guild.":"이미 길드에 가입되어 있습니다.",
 "Insufficient Gigas.":"기가가 부족합니다.",
 "General item":"일반 아이템",
 "Collection item":"수집 아이템",
 "Gigas":"기가",
 "You cannot register yourself as your buddy.  Please try again.":"자기 자신을 친구로 등록할 수 없습니다.",
 "Already registered as a friend.  Please check your friends list and try again.":"이미 친구로 등록되어 있습니다.",
 "Your friends list is full.":"친구 목록이 가득 찼습니다.",
 "You can only add players in the lobby to your friends list.":"로비에 있는 플레이어만 친구로 추가할 수 있습니다.",
 "Friend request was rejected or the player is unavailable.":"친구 요청이 거절되었거나 상대방이 접속할 수 없는 상태입니다.",
 "Friend request timed out.":"친구 요청 시간이 초과되었습니다.",
 "No pending friend request":"대기 중인 친구 요청이 없습니다."
}))phrases.set(en.replace(/\s+/g,' '),ko);

for(const [a,b] of Object.entries({Patch:'패치',Surge:'서지',Ram:'램','Play Time':'플레이 시간','Time':'시간','Retry result request':'결과 다시 요청하기'}))phrases.set(a,b);
for(const [en,ko] of Object.entries({'This room has already started':'이미 게임이 시작된 방입니다.','Solo':'개인전','Team':'팀전','PLAY':'게임 중','WAIT':'대기 중','Base':'기지전','BASE VS BASE':'기지 대 기지','ATTACK':'공격','DEFENSE':'방어','Def!':'방어!','Go!':'돌격!','Macro':'매크로','Winner of Second Prize':'2위','Game MVP':'최우수 플레이어'}))phrases.set(en,ko);
export function koSystemMessage(value){
 const s=String(value??'');
 const award=s.match(/^\[(.*?)\] has obtained <(.*)>\.$/);
 if(award){
  const body=award[2].replace(/^((?:Part|Item) Type: [^:]+):/,(match,label)=>koText(label)+': ');
  return '['+award[1]+'] 님이 '+body+'을(를) 획득했습니다.';
 }
 // Translate only system notifications; preserve the character's exact name.
 const movement=s.match(/^(.+?) has (entered|exited|joined|left)\.$/u);
 if(movement)return movement[1]+' 님이 '+(['entered','joined'].includes(movement[2])?'입장했습니다.':'퇴장했습니다.');
 if(s==='Items cannot be obtained because your inventory is full.')return '인벤토리가 가득 차 아이템을 획득할 수 없습니다.';
 return koText(s);
}

// V10.1: localize trade and guild messages without changing their protocol values.
Object.assign(extraStringIds,{"333": "거래할 캐릭터 이름을 입력하고 확인을 눌러 주세요. 거래를 완료하려면 두 플레이어 모두 확인을 눌러야 합니다.", "335": "캐릭터 이름:", "229": "캐릭터 이름을 입력해 주세요.", "230": "자기 자신과는 거래할 수 없습니다.", "233": "거래가 취소되었습니다.", "245": "%s 님이 거래를 요청했습니다. 수락하시겠습니까?"});
for(const [en,ko] of Object.entries({
  "Enter the name of the BOT you wish to trade with and click ok to begin trading.": "거래할 캐릭터 이름을 입력하고 확인을 눌러 주세요. 거래를 완료하려면 두 플레이어 모두 확인을 눌러야 합니다.",
  "Enter the name of the BOT you wish to trade with and click ok to begin trading. During the trade, you must both click confirm to accept the trade.": "거래할 캐릭터 이름을 입력하고 확인을 눌러 주세요. 거래를 완료하려면 두 플레이어 모두 확인을 눌러야 합니다.",
  "either has already been referred or was an ex-member": "이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.",
  "Trade can only be started in the lobby": "거래는 로비에서만 시작할 수 있습니다.",
  "Please enter a BOT name": "캐릭터 이름을 입력해 주세요.",
  "You cannot trade with yourself.": "자기 자신과는 거래할 수 없습니다.",
  "Target declined the trade request.": "상대방이 거래 요청을 거절했습니다.",
  "This player is either not logged in or cannot participate in a trade at the moment. Try again later.": "상대방이 접속 중이 아니거나 현재 거래할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  "There is no answer to your trade request.": "거래 요청에 응답이 없습니다.",
  "No pending trade invite": "대기 중인 거래 요청이 없습니다.",
  "No active trade session": "진행 중인 거래가 없습니다.",
  "Insufficient Gigas or Bot-stract.": "기가 또는 봇스트랙트가 부족합니다.",
  "Both players must click Complete first.": "두 플레이어 모두 거래 준비 완료 버튼을 먼저 눌러 주세요.",
  "Trading is currently disabled by the server administrator.": "관리자가 거래 기능을 비활성화했습니다.",
  "Unknown trade operation": "알 수 없는 거래 요청입니다.",
  "Enter the amount of Gigas to offer:": "거래할 기가 수량을 입력해 주세요.",
  "Enter the amount of Bot-stract to offer:": "거래할 봇스트랙트 수량을 입력해 주세요.",
  "Insufficient Bot-stract.": "봇스트랙트가 부족합니다.",
  "Trade completed!": "거래가 완료되었습니다!",
  "Trade was cancelled.": "거래가 취소되었습니다.",
  "(%s) has asked to trade. Do you accept?": "%s 님이 거래를 요청했습니다. 수락하시겠습니까?",
  "Select an item first.": "아이템을 먼저 선택해 주세요.",
  "BOT Name :": "캐릭터 이름:",
  "The guild you wish to join does not exist.": "가입하려는 길드가 존재하지 않습니다.",
  "You are already part of a guild.": "이미 길드에 가입되어 있습니다.",
  "The guild is full.": "길드 인원이 가득 찼습니다.",
  "Already requested.": "이미 가입 요청을 보냈습니다.",
  "Unable to apply to the guild": "길드 가입 요청을 처리하지 못했습니다.",
  "No pending guild application.": "대기 중인 길드 가입 신청이 없습니다.",
  "Only the guild master can invite players.": "길드장만 플레이어를 초대할 수 있습니다.",
  "You cannot invite yourself.": "자기 자신을 초대할 수 없습니다.",
  "The player has refused the guild invite": "상대방이 길드 초대를 거절했습니다.",
  "This player is either not logged in or cannot answer the request at the moment.": "상대방이 접속 중이 아니거나 현재 요청에 응답할 수 없습니다.",
  "There is no answer to your guild invite": "길드 초대에 응답이 없습니다.",
  "No pending guild invite": "대기 중인 길드 초대가 없습니다."
}))phrases.set(en,ko);

// V10.2: social, gift and guild text IDs verified against the supplied UI manifest.
Object.assign(extraStringIds,{
  "23": "자기 자신에게 귓속말을 보낼 수 없습니다.",
  "76": "친구 요청이 거절되었거나 상대방이 현재 친구 요청을 받을 수 없습니다.",
  "77": "요청 시간이 초과되었습니다.",
  "78": "친구는 최대 10명까지 등록할 수 있습니다.",
  "79": "친구 삭제에 실패했습니다. 다시 시도해 주세요.",
  "80": "메시지함이 가득 찼습니다.",
  "81": "받은 메시지가 없습니다.",
  "82": "메시지 위치가 올바르지 않습니다.",
  "83": "선물함이 가득 찼습니다. 일부 선물을 삭제해 주세요.",
  "84": "선물 제목을 입력해 주세요.",
  "85": "선물 종류가 올바르지 않습니다.",
  "86": "선물 위치가 올바르지 않습니다.",
  "96": "이미 친구 목록에 등록된 플레이어입니다.",
  "100": "접속 중인 플레이어가 아닙니다.",
  "119": "선물할 수 없는 아이템입니다.",
  "120": "길드에 가입되어 있거나 코인 아이템을 장착 중인 캐릭터는 삭제할 수 없습니다. 확인 후 다시 시도해 주세요.",
  "123": "귓속말",
  "140": "자기 자신을 추천할 수 없습니다.",
  "141": "이 캐릭터는 추천할 수 없습니다.",
  "142": " 님을 찾을 수 없습니다.",
  "143": " 이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.",
  "144": " 님을 추천했습니다. 미니봇이 선물로 지급되었습니다. 선물함을 확인해 주세요.",
  "145": "선물 종류가 올바르지 않습니다.",
  "146": "선택한 아이템은 다른 플레이어에게 선물할 수 없습니다.",
  "147": "선물을 먼저 선택해 주세요.",
  "148": "이미 받은 선물입니다. 필요 없는 선물 기록은 삭제해 주세요.",
  "149": "받을 수 있는 아이템이 없습니다.",
  "150": "선물 제목을 입력해 주세요.",
  "151": "선물 제목이 올바르지 않습니다.",
  "152": "선물을 먼저 선택해 주세요.",
  "153": "선물할 기가 수량을 입력해 주세요.",
  "154": "선물할 수집 아이템 수량을 입력해 주세요.",
  "155": "삭제할 선물을 선택해 주세요.",
  "177": "메시지 종류가 올바르지 않습니다.",
  "178": "메시지를 입력해 주세요.",
  "180": "읽을 메시지를 선택해 주세요.",
  "184": "자기 자신을 추천할 수 없습니다.",
  "185": " 님을 찾을 수 없습니다.",
  "186": " 이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.",
  "187": " 님을 추천했습니다. 미니봇이 선물로 지급되었습니다. 선물함을 확인해 주세요.",
  "203": "기가 아이템을 구매했습니다.",
  "204": "코인 아이템을 구매했습니다.",
  "213": "플레이어를 선택해 주세요.",
  "214": "친구를 선택해 주세요.",
  "215": "다른 플레이어에게만 사용할 수 있는 기능입니다. 본인 정보는 내 정보에서 확인해 주세요.",
  "217": "메시지 서비스 오류로 잠시 이용할 수 없습니다.",
  "218": "친구 목록에서 친구를 선택해 주세요.",
  "219": "친구 또는 같은 길드원에게만 메시지를 보낼 수 있습니다.",
  "221": "로비에 있는 플레이어만 친구로 추가할 수 있습니다.",
  "222": "플레이어 목록에서 캐릭터를 선택해 주세요.",
  "223": "자기 자신을 친구로 등록할 수 없습니다.",
  "224": "이미 친구로 등록되어 있습니다.",
  "225": "친구 목록에 등록된 친구만 삭제할 수 있습니다.",
  "226": "삭제할 친구를 선택해 주세요.",
  "228": "대상 캐릭터를 선택해 주세요.",
  "229": "캐릭터 이름을 입력해 주세요.",
  "230": "자기 자신과는 거래할 수 없습니다.",
  "231": "거래 요청에 응답이 없습니다.",
  "232": "상대방이 접속 중이 아니거나 현재 거래할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  "233": "거래 요청을 거절했습니다.",
  "234": "거래 요청에 응답이 없습니다.",
  "242": "%s 님의 응답을 기다리는 중입니다.",
  "243": "%s 님이 친구 요청을 보냈습니다. 수락하시겠습니까?",
  "244": "거래 요청의 응답을 기다리는 중입니다.",
  "245": "%s 님이 거래를 요청했습니다. 수락하시겠습니까?",
  "294": "캐릭터 정보",
  "295": "친구 추가",
  "296": "쪽지 보내기",
  "297": "친구 삭제",
  "298": "선물 보내기",
  "367": "길드가 생성되었습니다. 길드장이 되었습니다.",
  "368": "이미 길드에 가입되어 있습니다.",
  "369": "이미 같은 이름의 길드가 있습니다.",
  "370": "캐릭터 아이디를 찾을 수 없습니다.",
  "371": "기가가 부족합니다.",
  "372": "길드 정보가 없습니다.",
  "373": "길드 이름이 올바르지 않습니다.",
  "374": "자기 자신을 초대할 수 없습니다.",
  "375": "길드 초대에 대한 응답을 기다리는 중입니다.",
  "376": "길드 초대에 응답이 없습니다.",
  "377": "길드 이름을 입력해 주세요. 이름은 4글자 이상이어야 합니다. 길드 생성에 30,000 기가가 필요합니다.",
  "380": "길드 이름:",
  "381": "가입할 길드 이름을 입력해 주세요.",
  "382": "길드 가입 신청을 취소하시겠습니까?",
  "383": "길드에 초대할 캐릭터 이름을 입력해 주세요.",
  "385": "캐릭터 이름:",
  "386": "자기 자신을 길드에서 추방할 수 없습니다.",
  "387": "%s 님을 길드에서 추방하시겠습니까?",
  "388": "길드에 더 이상 가입할 수 있는 자리가 없습니다.",
  "389": "길드 정원을 %d명에서 %d명으로 늘리시겠습니까? 확장 비용은 %s 기가입니다.",
  "391": "길드에서 탈퇴하시겠습니까?",
  "392": "%s 님이 길드에 초대했습니다. 수락하시겠습니까?",
  "393": "상대방이 접속 중이 아니거나 현재 요청에 응답할 수 없습니다.",
  "394": "상대방이 길드 초대를 거절했습니다.",
  "395": "길드 초대에 응답이 없습니다.",
  "396": "%s 님이 길드에 가입했습니다.",
  "397": "%s 님을 길드에 가입시킬 수 없습니다. (오류: %d)",
  "398": "길드 가입을 신청했습니다. 길드장이 승인하면 가입됩니다.",
  "399": "이미 길드에 가입되어 있습니다.",
  "400": "이미 가입 신청을 보냈습니다.",
  "401": "가입하려는 길드가 존재하지 않습니다.",
  "402": "길드 정원이 가득 찼습니다.",
  "403": "길드 가입 신청을 처리하지 못했습니다.",
  "404": "길드 초대를 거절했습니다.",
  "405": "길드 초대를 거절하지 못했습니다. (오류: %d)",
  "406": "길드에서 탈퇴했습니다.",
  "407": "길드 정원이 확장되었습니다. 길드 정보에서 확인해 주세요.",
  "408": "길드 정원을 더 이상 늘릴 수 없습니다.",
  "409": "길드 확장에 필요한 기가가 부족합니다.",
  "410": "길드를 확장하지 못했습니다. (오류: %d)",
  "411": "길드 이름: %s",
  "412": "생성일: %s",
  "413": "길드 인원: %d명 (최대 %d명)",
  "414": "길드 점수: %d점",
  "415": "길드 순위: %d위 (전체 %d개 길드)",
  "416": "%3d   %-14s %d점",
  "417": "%s 님의 길드 가입 신청을 승인하시겠습니까?",
  "418": "%s 님의 길드 가입 신청을 거절하시겠습니까?",
  "419": "[레벨 %d] %s",
  "420": "길드장: %s",
  "421": "길드에 가입했습니다.",
  "422": "길드에서 추방되었습니다.",
  "423": "길드 가입 신청이 거절되었습니다.",
  "424": "길드 이름이 올바르지 않습니다. 영문과 숫자만 사용할 수 있습니다.",
  "425": "길드를 생성하려면 레벨 30 이상이어야 합니다.",
  "430": "메시지를 보냈습니다!",
  "431": "새 쪽지가 도착했습니다!",
  "434": "선물을 받을 캐릭터 이름을 입력해 주세요.",
  "437": "자기 자신에게 선물을 보낼 수 없습니다.",
  "438": "자기 자신에게 메시지를 보낼 수 없습니다.",
  "445": "일반 아이템",
  "446": "기가",
  "447": "수집 아이템",
  "457": "선물할 기가 수량을 입력해 주세요.",
  "458": "선물할 봇스트랙트 수량을 입력해 주세요.",
  "459": "(최대: %d)",
  "465": "길드",
  "473": "선물",
  "474": "쪽지",
  "476": "친구",
  "477": "길드",
  "527": "길드 공지가 변경되었습니다!",
  "528": "길드 인원이 최대 정원에 도달하여 더 이상 확장할 수 없습니다.",
  "529": "길드 정원이 확장되었습니다!",
  "530": "길드장만 구매할 수 있는 아이템입니다!"
});
for(const [en,ko] of Object.entries({
  "You cannot whisper to yourself!": "자기 자신에게 귓속말을 보낼 수 없습니다.",
  "Your friend request was denied or this player cannot accept friend requests at the moment.": "친구 요청이 거절되었거나 상대방이 현재 친구 요청을 받을 수 없습니다.",
  "Request timed out.": "요청 시간이 초과되었습니다.",
  "You cannot add any more players in your friend list! The maximum capacity of your friends list is 10.": "친구는 최대 10명까지 등록할 수 있습니다.",
  "Failed to delete friend from friends list.  Please try again.": "친구 삭제에 실패했습니다. 다시 시도해 주세요.",
  "Your message box is full.  You cannot write any more messages.": "메시지함이 가득 찼습니다.",
  "There are no messages.  Please check your message list and try again.": "받은 메시지가 없습니다.",
  "Incorrect message location.": "메시지 위치가 올바르지 않습니다.",
  "Your gift box is full.  Please remove some items.": "선물함이 가득 찼습니다. 일부 선물을 삭제해 주세요.",
  "Please add a title to the gift message.": "선물 제목을 입력해 주세요.",
  "Incorrect gift type.": "선물 종류가 올바르지 않습니다.",
  "Incorrect gift location.": "선물 위치가 올바르지 않습니다.",
  "This player is already on your friends list.": "이미 친구 목록에 등록된 플레이어입니다.",
  "This player is not logged in.": "접속 중인 플레이어가 아닙니다.",
  "This item cannot be sent as a gift.": "선물할 수 없는 아이템입니다.",
  "You cannot delete your BOT if you are still in a guild or have coin items equipped.  Please make these adjustments and try again.": "길드에 가입되어 있거나 코인 아이템을 장착 중인 캐릭터는 삭제할 수 없습니다. 확인 후 다시 시도해 주세요.",
  "Whisper": "귓속말",
  "You cannot refer yourself": "자기 자신을 추천할 수 없습니다.",
  "This BOT cannot be referred.": "이 캐릭터는 추천할 수 없습니다.",
  "does not exist.": "님을 찾을 수 없습니다.",
  "either has already been referred or was an ex-member": "이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.",
  "has been referred.  A mini bot has been sent to you as a gift.  Please check your gift box.": "님을 추천했습니다. 미니봇이 선물로 지급되었습니다. 선물함을 확인해 주세요.",
  "The selected item cannot be sent to someone else as a gift.": "선택한 아이템은 다른 플레이어에게 선물할 수 없습니다.",
  "Gifts have not been selected.  Please check and try again.": "선물을 먼저 선택해 주세요.",
  "This gift box has already been emptied.  If you do not need it anymore, please delete it.": "이미 받은 선물입니다. 필요 없는 선물 기록은 삭제해 주세요.",
  "You have nothing.  Please check and try again.": "받을 수 있는 아이템이 없습니다.",
  "This has no gift title.  Please check and try again.": "선물 제목을 입력해 주세요.",
  "Invalid title.  Titles can only be in letters and numbers.": "선물 제목이 올바르지 않습니다.",
  "game points have not been input.  Please try again.": "선물할 기가 수량을 입력해 주세요.",
  "Collected items have not been input.  Please try again.": "선물할 수집 아이템 수량을 입력해 주세요.",
  "The gift you wish to delete has not been selected.  Please select one and try again.": "삭제할 선물을 선택해 주세요.",
  "Incorrect message type.": "메시지 종류가 올바르지 않습니다.",
  "There is no message entered  Please try again.": "메시지를 입력해 주세요.",
  "You did not select a message to read.  Please try again.": "읽을 메시지를 선택해 주세요.",
  "You cannot refer yourself.": "자기 자신을 추천할 수 없습니다.",
  "You have successfully purchased a Gigas item.": "기가 아이템을 구매했습니다.",
  "You have successfully purchased a Coin item.": "코인 아이템을 구매했습니다.",
  "No player selected.  Please select a player and try again.": "플레이어를 선택해 주세요.",
  "No friend selected.  Please select a friend and try again.": "친구를 선택해 주세요.",
  "This function only applies to other players.  Go to My Info to find out about yourself.": "다른 플레이어에게만 사용할 수 있는 기능입니다. 본인 정보는 내 정보에서 확인해 주세요.",
  "Due to a message service error message service will be closed temporarily.  For more information, please contact the BOTS web site.": "메시지 서비스 오류로 잠시 이용할 수 없습니다.",
  "A buddy has not been selected from your buddy list.  Please select a buddy and try again.": "친구 목록에서 친구를 선택해 주세요.",
  "You can only send a message to your buddies or same guild members.  Please try again.": "친구 또는 같은 길드원에게만 메시지를 보낼 수 있습니다.",
  "You can only add players in the lobby to your friends list.": "로비에 있는 플레이어만 친구로 추가할 수 있습니다.",
  "A player has not been selected from the player list.  Please select one and try again.": "플레이어 목록에서 캐릭터를 선택해 주세요.",
  "You cannot register yourself as your buddy.  Please try again.": "자기 자신을 친구로 등록할 수 없습니다.",
  "Already registered as a friend.  Please check your friends list and try again.": "이미 친구로 등록되어 있습니다.",
  "You can only delete a friend already on your friend's list.": "친구 목록에 등록된 친구만 삭제할 수 있습니다.",
  "The friend you wish to delete has not been selected.  Please select one and try again.": "삭제할 친구를 선택해 주세요.",
  "The target has not been selected.  Please select the target and try again.": "대상 캐릭터를 선택해 주세요.",
  "Please enter a BOT name": "캐릭터 이름을 입력해 주세요.",
  "You cannot trade with yourself.": "자기 자신과는 거래할 수 없습니다.",
  "There is no answer on your trade request.": "거래 요청에 응답이 없습니다.",
  "This player is either not logged in or cannot participate in a trade at the moment. Try again later.": "상대방이 접속 중이 아니거나 현재 거래할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  "You have rejected the trade request.": "거래 요청을 거절했습니다.",
  "There is no answer to your trade request.": "거래 요청에 응답이 없습니다.",
  "Waiting for (%s)'s answer.": "%s 님의 응답을 기다리는 중입니다.",
  "(%s) has asked to be a buddy.": "%s 님이 친구 요청을 보냈습니다. 수락하시겠습니까?",
  "Waiting for an answer to the trade request.": "거래 요청의 응답을 기다리는 중입니다.",
  "(%s) has asked to trade.  Do you accept?": "%s 님이 거래를 요청했습니다. 수락하시겠습니까?",
  "Examine player": "캐릭터 정보",
  "Add as Friend": "친구 추가",
  "Send a message": "쪽지 보내기",
  "Delete as Friend": "친구 삭제",
  "Send a gift": "선물 보내기",
  "A new guild has been made. You are the guild master.": "길드가 생성되었습니다. 길드장이 되었습니다.",
  "Already joined a guild.": "이미 길드에 가입되어 있습니다.",
  "A guild with the same name already exists.": "이미 같은 이름의 길드가 있습니다.",
  "Unable to find the User ID.": "캐릭터 아이디를 찾을 수 없습니다.",
  "Insufficient Gigas.": "기가가 부족합니다.",
  "There is no information on the guild.": "길드 정보가 없습니다.",
  "Incorrect guild name.": "길드 이름이 올바르지 않습니다.",
  "You cannot invite yourself.": "자기 자신을 초대할 수 없습니다.",
  "Waiting for an answer to your guild invitation.": "길드 초대에 대한 응답을 기다리는 중입니다.",
  "There is no answer to your guild invitation": "길드 초대에 응답이 없습니다.",
  "Please name your guild. Guild names must be at least 4 characters long. You will be charged 30,000 Gigas to create a guild.": "길드 이름을 입력해 주세요. 이름은 4글자 이상이어야 합니다. 길드 생성에 30,000 기가가 필요합니다.",
  "Guild Name :": "길드 이름:",
  "Type in the name of the guild you want to join.": "가입할 길드 이름을 입력해 주세요.",
  "Do you want to change your mind about applying to the guild?": "길드 가입 신청을 취소하시겠습니까?",
  "Please enter the name of the BOT you wish to invite to the guild.": "길드에 초대할 캐릭터 이름을 입력해 주세요.",
  "BOT name :": "캐릭터 이름:",
  "You cannot force yourself out of the guild.": "자기 자신을 길드에서 추방할 수 없습니다.",
  "Would you like to expel (%s) out of the guild?": "%s 님을 길드에서 추방하시겠습니까?",
  "You cannot accept any more members to your guild.": "길드에 더 이상 가입할 수 있는 자리가 없습니다.",
  "Do you want to increase the capacity of your guild from(%d) to (%d)? The amount of Gigas needed to extend the guild is (%s)Gigas.": "길드 정원을 %d명에서 %d명으로 늘리시겠습니까? 확장 비용은 %s 기가입니다.",
  "Please confirm that you want to quit the guild.": "길드에서 탈퇴하시겠습니까?",
  "%s  has invited you to a guild.  Do you accept?": "%s 님이 길드에 초대했습니다. 수락하시겠습니까?",
  "This player is either not logged in or cannot answer the request at the moment.": "상대방이 접속 중이 아니거나 현재 요청에 응답할 수 없습니다.",
  "The player has refused the guild invite": "상대방이 길드 초대를 거절했습니다.",
  "There is no answer to your guild invite": "길드 초대에 응답이 없습니다.",
  "%s has been added to your guild.": "%s 님이 길드에 가입했습니다.",
  "%s cannot be added to the guild.(eno=%d)": "%s 님을 길드에 가입시킬 수 없습니다. (오류: %d)",
  "You have applied to join a guild.  You will become a member if the guild master accepts your application.": "길드 가입을 신청했습니다. 길드장이 승인하면 가입됩니다.",
  "You are already part of a guild.": "이미 길드에 가입되어 있습니다.",
  "Already requested.": "이미 가입 신청을 보냈습니다.",
  "The guild you wish to join does not exist.": "가입하려는 길드가 존재하지 않습니다.",
  "The guild is full.": "길드 정원이 가득 찼습니다.",
  "Unable to apply to the guild": "길드 가입 신청을 처리하지 못했습니다.",
  "You have refused the guild invitation": "길드 초대를 거절했습니다.",
  "You cannot refuse the guild invitation(eno=%d)": "길드 초대를 거절하지 못했습니다. (오류: %d)",
  "You have been withdrawn from the guild.": "길드에서 탈퇴했습니다.",
  "The guild has been expanded.  Check [GUILD INFO] to confirm.": "길드 정원이 확장되었습니다. 길드 정보에서 확인해 주세요.",
  "The guild cannot be expanded anymore": "길드 정원을 더 이상 늘릴 수 없습니다.",
  "You have insufficient gold to extend the guild.": "길드 확장에 필요한 기가가 부족합니다.",
  "Unable to expand the guild. (eno=%d)": "길드를 확장하지 못했습니다. (오류: %d)",
  "Guild Name: %s": "길드 이름: %s",
  "Date Created: %s": "생성일: %s",
  "Guild Size: %d (Max: %d)": "길드 인원: %d명 (최대 %d명)",
  "Guild Points: %d point": "길드 점수: %d점",
  "Guild Ranking: %d th(from entire(%d)guilds)": "길드 순위: %d위 (전체 %d개 길드)",
  "%3d   %-14s %d points": "%3d   %-14s %d점",
  "Do you accept (%s)'s request to join?": "%s 님의 길드 가입 신청을 승인하시겠습니까?",
  "Do you refuse (%s)'s request to join?": "%s 님의 길드 가입 신청을 거절하시겠습니까?",
  "[Level%d]%s": "[레벨 %d] %s",
  "Guild Master : %s": "길드장: %s",
  "You joined to the guild.": "길드에 가입했습니다.",
  "You were expelled from the guild.": "길드에서 추방되었습니다.",
  "The guild joining application was refused.": "길드 가입 신청이 거절되었습니다.",
  "Invalid guild name.  Please use only numbers and letters, no spaces or symbols.": "길드 이름이 올바르지 않습니다. 영문과 숫자만 사용할 수 있습니다.",
  "You must be at least level 30 before you can create a guild.": "길드를 생성하려면 레벨 30 이상이어야 합니다.",
  "Message sent!": "메시지를 보냈습니다!",
  "New memo arrived!": "새 쪽지가 도착했습니다!",
  "The futures input the name of the user whom it will receive.": "선물을 받을 캐릭터 이름을 입력해 주세요.",
  "There is not a possibility of sending the futures to oneself.": "자기 자신에게 선물을 보낼 수 없습니다.",
  "You cannot send a message to yourself.": "자기 자신에게 메시지를 보낼 수 없습니다.",
  "General item": "일반 아이템",
  "Gigas": "기가",
  "Collection item": "수집 아이템",
  "Please enter the amount of Gigas.": "선물할 기가 수량을 입력해 주세요.",
  "Please enter the amount of Bot-stract.": "선물할 봇스트랙트 수량을 입력해 주세요.",
  "(max : %d)": "(최대: %d)",
  "Guild": "길드",
  "Gift": "선물",
  "Memo": "쪽지",
  "Friend": "친구",
  "Guild notice has been updated!": "길드 공지가 변경되었습니다!",
  "You have reached the maximum number of guild members. Cannot be expanded more.!": "길드 인원이 최대 정원에 도달하여 더 이상 확장할 수 없습니다.",
  "Guild expansion has succeeded.!": "길드 정원이 확장되었습니다!",
  "Only guild masters can purchase the item.!": "길드장만 구매할 수 있는 아이템입니다!",
  "Enter the lobby first": "먼저 로비에 입장해 주세요.",
  "Select a channel first": "먼저 채널에 접속해 주세요.",
  "Friends can only be added in the lobby": "친구는 로비에서만 추가할 수 있습니다.",
  "A player has not been selected from the player list.": "플레이어 목록에서 캐릭터를 선택해 주세요.",
  "A player has not been selected.": "캐릭터를 선택해 주세요.",
  "Your friends list is full.": "친구는 최대 10명까지 등록할 수 있습니다.",
  "Friend request was rejected or the player is unavailable.": "친구 요청이 거절되었거나 상대방이 현재 요청을 받을 수 없습니다.",
  "Friend request timed out.": "친구 요청 시간이 초과되었습니다.",
  "No pending friend request": "대기 중인 친구 요청이 없습니다.",
  "The friend you wish to delete has not been selected.": "삭제할 친구를 선택해 주세요.",
  "Enter a valid player name": "올바른 캐릭터 이름을 입력해 주세요.",
  "Join a guild before using Guild chat": "길드에 가입한 후 길드 채팅을 이용해 주세요.",
  "Invalid match chat macro": "사용할 수 없는 채팅 매크로입니다.",
  "Enter the Sector first": "먼저 행성전에 입장해 주세요.",
  "No recent whisper to reply to.": "답장할 최근 귓속말이 없습니다.",
  "Guild status updated.": "길드 상태가 변경되었습니다.",
  "Only the guild master can invite players.": "길드장만 플레이어를 초대할 수 있습니다.",
  "Only the guild master can expel members.": "길드장만 길드원을 추방할 수 있습니다.",
  "Unable to expel player from guild.": "길드원을 추방하지 못했습니다.",
  "Only the guild master can view applications.": "길드장만 가입 신청 목록을 확인할 수 있습니다.",
  "Only the guild master can process applications.": "길드장만 가입 신청을 승인하거나 거절할 수 있습니다.",
  "Only the guild master can expand the guild.": "길드장만 길드를 확장할 수 있습니다.",
  "Not currently in a guild.": "가입한 길드가 없습니다.",
  "Expel all other members before disbanding the guild.": "길드를 해산하려면 다른 길드원이 모두 탈퇴하거나 추방되어야 합니다.",
  "Unable to withdraw from guild.": "길드에서 탈퇴하지 못했습니다.",
  "Only the guild master can change the guild notice.": "길드장만 길드 공지를 변경할 수 있습니다.",
  "Unable to update guild notice.": "길드 공지를 변경하지 못했습니다.",
  "Guild actions are currently disabled by the server administrator.": "관리자가 길드 기능을 비활성화했습니다.",
  "Unknown guild operation": "알 수 없는 길드 요청입니다.",
  "Memos are currently disabled by the server administrator.": "관리자가 쪽지 기능을 비활성화했습니다.",
  "Gifts are currently disabled by the server administrator.": "관리자가 선물 기능을 비활성화했습니다.",
  "Unknown memo operation": "알 수 없는 쪽지 요청입니다.",
  "Unknown gift operation": "알 수 없는 선물 요청입니다.",
  "Unable to load memos.": "쪽지 목록을 불러오지 못했습니다.",
  "You cannot send a memo to a player who has blocked you.": "나를 차단한 플레이어에게 쪽지를 보낼 수 없습니다.",
  "Unable to send memo (player not found or inbox full).": "쪽지를 보내지 못했습니다. 상대방의 접속 정보와 쪽지함 용량을 확인해 주세요.",
  "Memo could not be opened.": "쪽지를 열지 못했습니다.",
  "Unable to delete memo.": "쪽지를 삭제하지 못했습니다.",
  "Unable to load gifts.": "선물 목록을 불러오지 못했습니다.",
  "You cannot send a gift to a player who has blocked you.": "나를 차단한 플레이어에게 선물을 보낼 수 없습니다.",
  "Unable to send gift (player not found, insufficient balance, or gift box full).": "선물 전송에 실패했습니다. 캐릭터 이름, 보유 재화 및 상대방 선물함을 확인해 주세요.",
  "Insufficient balance to gift item.": "아이템 선물에 필요한 재화가 부족합니다.",
  "Unable to send shop gift.": "상점 아이템 선물에 실패했습니다.",
  "Please select a gift.": "선물을 선택해 주세요.",
  "Your armory inventory is full.": "인벤토리가 가득 찼습니다.",
  "Your inventory is full.": "인벤토리가 가득 찼습니다.",
  "Unable to receive gift.": "선물을 받지 못했습니다.",
  "Unable to delete gift.": "선물을 삭제하지 못했습니다.",
  "Gift received!": "선물을 받았습니다!",
  "Gift sent!": "선물을 보냈습니다!",
  "Gift deleted!": "선물을 삭제했습니다!",
  "Gift box is full.": "선물함이 가득 찼습니다.",
  "You do not have enough Coins.": "코인이 부족합니다.",
  "This item is unavailable for purchase.": "구매할 수 없는 아이템입니다.",
  "This item cannot be sold or is no longer in that slot.": "판매할 수 없거나 해당 위치에 아이템이 없습니다.",
  "You cannot delete your BOT if you are still in a guild or have money items equipped. Please make these adjustments and try again.": "길드에 가입되어 있거나 코인 아이템을 장착 중인 캐릭터는 삭제할 수 없습니다. 확인 후 다시 시도해 주세요.",
  "Guild gift": "길드 선물",
  "Guild Gift": "길드 선물",
  "Send guild gift": "길드 선물 보내기",
  "You received a guild gift!": "길드 선물을 받았습니다!",
  "Guild gift sent!": "길드 선물을 보냈습니다!",
  "Guild notice": "길드 공지",
  "Guild Information": "길드 정보",
  "Guild Join Requests": "길드 가입 신청",
  "Gift type": "선물 종류"
}))phrases.set(en.replace(/\s+/g,' ').trim(),ko);

phrases.set('Unknown friend operation','알 수 없는 친구 요청입니다.');

// UI-profile overrides may contain a saved copy of the old English string.
// Localize known English system text even when it bypasses the native ID table,
// while preserving intentional custom text and player-authored contents.
export function koProfileText(id,source,override){
  if(override==null)return koManifestText(id,source);
  const value=String(override);
  const normalized=s=>String(s??'').replace(/\s+/g,' ').trim();
  if(normalized(value)===normalized(source))return koManifestText(id,source);
  return koDialogText(value);
}
export function koDialogText(value){
  const raw=String(value??'');
  const s=raw.replace(/\s+/g,' ').trim();
  const translated=koText(s);
  if(translated!==s)return translated;
  const native=s.match(/^Native message\s+(\d+)$/i);
  if(native)return koNativeMessage(Number(native[1]));
  let m=s.match(/^Do you want to increase the capacity of your guild from\s*\((\d+)\)\s*to\s*\((\d+)\)\? The amount of Gigas needed to extend the guild is\s*\(([\d,]+)\)\s*Gigas\.?$/i);
  if(m)return `길드 정원을 ${m[1]}명에서 ${m[2]}명으로 늘리시겠습니까? 확장 비용은 ${m[3]} 기가입니다.`;
  m=s.match(/^Would you like to expel \((.+)\) out of the guild\?$/i);
  if(m)return `${m[1]} 님을 길드에서 추방하시겠습니까?`;
  m=s.match(/^Date Created:\s*(.+)$/i);
  if(m)return `생성일: ${m[1]}`;
  m=s.match(/^Guild Size:\s*(\d+)\s*\(Max:\s*(\d+)\)$/i);
  if(m)return `길드 인원: ${m[1]}명 (최대 ${m[2]}명)`;
  m=s.match(/^Guild Points:\s*([\d,]+)\s*points?$/i);
  if(m)return `길드 점수: ${m[1]}점`;
  m=s.match(/^Guild Master\s*:\s*(.+)$/i);
  if(m)return `길드장: ${m[1]}`;
  return raw;
}
for(const [en,ko] of Object.entries({
  'On':'켜기','Off':'끄기','Chat':'채팅','Gift':'선물','Memo':'쪽지','Trade':'거래','Friend':'친구','Guild':'길드',
  'This key is already being used. Please check and try again.':'이미 사용 중인 키입니다. 다른 키를 선택해 주세요.',
  'You cannot add anymore BOTS to your Block List. (Limit 20)':'차단 목록에는 최대 20명까지 등록할 수 있습니다.',
  'This BOT is already on the list!':'이미 차단 목록에 등록되어 있습니다.',
  'Cannot find this BOT, check the name and try again.':'캐릭터를 찾을 수 없습니다. 이름을 확인해 주세요.'
}))phrases.set(en,ko);

export function koNativeMessage(id){
  const n=Number(id);
  if(!Number.isSafeInteger(n)||n<0)return '요청을 처리하지 못했습니다.';
  return extraStringIds[n]??koStrings[n]??`요청을 처리하지 못했습니다. (메시지 번호: ${n})`;
}

Object.assign(extraStringIds,{157:'캐릭터 유형과 맞지 않는 아이템입니다.',481:'이미 차단 목록에 등록되어 있습니다.',482:'캐릭터를 찾을 수 없습니다. 이름을 확인해 주세요.'});

// V11.0: combat message text only.
for(const [en,ko] of Object.entries({"Game Start": "게임 시작", "Stage Clear": "스테이지 클리어", "Mission Failed": "임무 실패", "Victory": "승리", "Defeat": "패배", "Time Over": "시간 초과", "Boss Appeared": "보스가 등장했습니다!", "Base Destroyed": "기지가 파괴되었습니다!", "You are dead": "캐릭터가 사망했습니다.", "Spectator Mode": "관전 모드", "Not enough items": "아이템이 부족합니다.", "Connection Lost": "서버 연결이 끊겼습니다.", "Due to system overload, the game is temporarily unavailable.": "시스템 과부하로 일시적으로 게임을 이용할 수 없습니다.", "Sector mission paused.": "행성전이 일시 정지되었습니다.", "Base match paused.": "기지전이 일시 정지되었습니다.", "Battle match paused.": "대전이 일시 정지되었습니다.", "Retry result request": "결과 요청 재시도", "Authoritative multiplayer match in progress (match continues while menu is open).": "멀티플레이 진행 중입니다. 메뉴를 열어도 게임은 계속됩니다."})) { phrases.set(en,ko); phrases.set(en+".",ko); phrases.set(en+"!",ko); }
