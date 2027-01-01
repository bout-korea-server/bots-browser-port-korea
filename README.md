# BOTS Browser Port Korea,Bout korea,Bots korea,Bout eagle,Bots acclaim,바우트 한국,바우트코리아,바우트 웹싸이트
Bout eagle, Bout cheetah, bout evolution, bout acclaim,t-bot, T-bot, ohkabots,ohka bots,bots acclaim,bot acclaim,bout korea,bout kr,bout web,bouthomepage,한국바우트,한국 바우트,바우트 웹페이지,바우트 홈페이지로 게임,바우트서버구축,바우트 서버 구축,바우트 서버구축
## 바우트 한국어 웹게임 프로젝트
우측 Releases 또는 저장소 및 자료실에 실시간으로 업로드시 업데이트파일 첨부

<p align="center">
  <img src="assets/로비.png" alt="로비" width="800">
</p>

<p align="center">
  <img src="assets/상점.png" alt="상점" width="800">
</p>

<p align="center">
  <img src="assets/친구.png" alt="친구" width="800">
</p>

<p align="center">
  <img src="assets/패배.png" alt="패배" width="800">
</p>

<p align="center">
  <img src="assets/인게임.png" alt="인게임" width="800">
</p>

<p align="center">
  <img src="assets/방만들기.png" alt="방만들" width="800">
</p>


## 게임 소개
전체화면 와이드 해상도 키거나 끄기 :F11(단축키)
일부 크롬브라우저, 보안성 노턴브라우저,백신이나 백신관련 VPN브라우저등에 사용시 깨짐이 발생합니다.MS엣지브라우저 최신버전업데이트후 추천합니다.

## 게임이슈 또는 오류
전체UI나 모든 부분을 한국어는 미적용, 이미지로 적용되있는 UI는 영어로 되어있어서 일부 생략
서버나 DB적용된 공지사항적용시 한글이든 영어든 긴문장등 ????로부분은 수정을 못하였습니다.아직

추억의 온라인 게임 바우트(BOTS)를
브라우저에서 즐길 수 있도록 개선하는
비공식 한국어 프로젝트입니다.
바우트클래식, 바우트한국서버,바우트한국,봇츠한국서버,봇츠웹서버,바우트웹서버,바우트 홈페이지,봇츠 홈페이지
봇츠온라인,바우트이글,바우트 이글,오카봇츠,오카 봇츠

## 설치 파일
Node.js 20+ (tested on Node 24) https://nodejs.org/en/download
Java JDK 8+ with javac (tested on OpenJDK 21) https://adoptium.net/ (JDK, Windows x64)
Python 3.10+ https://www.python.org/downloads/
MariaDB 10.11+ (or MySQL-compatible server): https://mariadb.org/download/
On Windows, run the included checksum-verified portable downloader (runtime/acquire-mariadb.ps1) — no Windows service is installed.
On Linux / macOS, use an existing MariaDB/MySQL server with BOTS_EXTERNAL_DB=1 (recommended).


## 실행
서버작동:Start BOTS Public.bat or  Start BOTS.bat
서버끄기:Start BOTS.bat
클라이언트:http://127.0.0.1:4173/


## 실행 방법
압축푼후에 폴더내부 상단 검색창에 PowerShell 실행하기
파일 탐색기 상단 주소창에 powershell을 입력하고 Enter 키를 누르세요.
아래 명령어 실행하기-MariaDB 자동 설치 명령어-복사
powershell -NoProfile -ExecutionPolicy Bypass -File .\runtime\acquire-mariadb.ps1


## 서버구동기 및 서버구동 오류 나는 오류 멘트(MariaDB오류)
(서버구동기)Start BOTS.bat 또는 Start BOTS Public실행

서버구동기 실행시 오류뜰경우(또는 서버자체가 오류날경우아래의 오류코드가 난다면 봐주세요)
BOTS local services ready. Login11000, game11002, database13306; loopback only.
Open http://127.0.0.1:4173/ (local test account: test / test). Stop BOTS.bat stops these services.
Traceback (most recent call last):
  File "C:\Users\user\Desktop\bots-browser-port-korea-main\bots-browser-port-korea-main\runtime\server-stack.py", line 312, in <module>
    if __name__=='__main__':main()
                            ^^^^^^
  File "C:\Users\user\Desktop\bots-browser-port-korea-main\bots-browser-port-korea-main\runtime\server-stack.py", line 288, in main
    raise RuntimeError(f'An owned service stopped ({detail}); see runtime/state logs.')
RuntimeError: An owned service stopped (mariadb (exit 0)); see runtime/state logs.

BOTS could not start. See the error above.
계속하려면 아무 키나 누르십시오 . . .

또는 아래의 오류 문구
added 15 packages, and audited 16 packages in 2s

3 packages are looking for funding
  run `npm fund` for details

found 0 vulnerabilities
Traceback (most recent call last):
  File "C:\Users\user\Desktop\bots-browser-port-korea-main\bots-browser-port-korea-main\runtime\server-stack.py", line 312, in <module>
    if __name__=='__main__':main()
                            ^^^^^^
  File "C:\Users\user\Desktop\bots-browser-port-korea-main\bots-browser-port-korea-main\runtime\server-stack.py", line 174, in main
    raise RuntimeError('MariaDB binaries not found. Run: powershell -File runtime/acquire-mariadb.ps1 (or install MariaDB on PATH, or set BOTS_EXTERNAL_DB=1).')
RuntimeError: MariaDB binaries not found. Run: powershell -File runtime/acquire-mariadb.ps1 (or install MariaDB on PATH, or set BOTS_EXTERNAL_DB=1).

BOTS could not start. See the error above.

원인:마리아 DB백신 오감지 및 미설치(예외및 복원후 다시 설치)

## MariaDB(마리아DB)오류로 인하여 설치 어려울경우 쉽게 설치방법

CMD에서 MariaDB 설치하기

1. 윈도우 키 + R → cmd 입력 → Enter

2. 아래 명령어를 순서대로 실행하세요.

cd /d "C:\Users\user\Desktop\bots-browser-port-korea-main\bots-browser-port-korea-main"
또는 
압축파일을 해제후 해당 폴더에 bots-browser-port-korea-main에서 상단 검색창에 cmd입력후 아래 문구 입력

powershell -NoProfile -ExecutionPolicy Bypass -File runtime/acquire-mariadb.ps1

3. 설치 완료 후 기존 서버 실행 BAT 파일을 다시 실행하세요.

※ 압축을 푼 폴더가 다르면 cd 명령어의 경로를 변경하세요.

## 서버구동기 및 서버 구동성공 멘트

서버구동기 성공
BOTS local services ready. Login11000, game11002, database13306; loopback only.
Open http://127.0.0.1:4173/ (local test account: test / test). Stop BOTS.bat stops these services.
만뜨면 성공 

## 게임 실행 또는 클라이언트 실행방법

클라이언트실행
게임 홈페이지:http://127.0.0.1:4173/

## 회원가입

클라이언트 회원가입 및 게임회원가입
회원가입 홈페이지:http://127.0.0.1:4173/register

## 회원가입 오류 안나는 방법

회원가입시
이메일주소를 입력안하면 가입이 안되는 경우가 있습니다.
가입하단에 정상적으로 가입되었는지 확인해주세요.

## 작동 환경(브라우저)

서버작동환경등 확인
서버 작동 상태:http://127.0.0.1:4173/api/health
전체화면 F11(보안브라우저, 및 일부 네트워크등 크롬브라우저 깨짐현상,microsoft edge브라우저 최신버전으로 실행시 오류없음)

## 주요 개발 항목

- 게임 한국어 패치
- 캐릭터 및 몬스터 한글화
- 게임 UI 개선
- 서버 구축 및 관리
- 게임 버그 수정
- 전체화면+와이드해상도
- 인터페이스 약간의 고해상도지원 및 고화질 몬스터공격 및 데미지시 임펙트 단결및 프레임 수정
- 모든 수정은 Chatgpt의 도움을 받았습니다

## 기타 실행에 필요한 파일이나 도움이되는 내용 (위에 구축이 불가능한 경우)
BOTS Browser Port | Windows 통합 구축·운영 안내서
작성 기준: 2026-12-30 (한국 시간)

바로 실행하기
01 / 현재 PC에서 다시 실행하는 방법
이 안내서는 Windows PC의 C:\BOTS 프로젝트와 C:\BOTS_DB에 수동 설치한 MariaDB를 기준으로 작성했습니다. 2026년 12월 30일 사용자가 제공한 실행 로그에서 로컬 서버 준비 상태 및 내부 DB 연결을 확인했습니다.


매일 서버를 켜는 방법 (CMD)
이미 설치가 끝난 PC라면 프로그램이나 DB를 다시 설치할 필요가 없습니다. 명령 프롬프트(CMD)를 열고 한 줄씩 입력합니다.
cd /d C:\BOTS
set "BOTS_MARIADB_DIR=C:\BOTS_DB\mariadb-10.11.15-winx64"
"Start BOTS.bat"
환경 변수는 현재 CMD 창에만 적용됩니다. 새 CMD를 열면 다시 지정해야 합니다. 서버는 실행 창을 닫지 않고 유지합니다.


접속 주소
게임: http://127.0.0.1:4173/
회원가입: http://127.0.0.1:4173/register
서버 관리자: http://127.0.0.1:4173/config.html
로컬 기본 테스트 계정: ID test / PW test (공개 모드에서는 기본적으로 비활성화).


정상 구동 확인
BOTS local services ready. Login11000, game11002,
database13306; loopback only.
실제 로그에서 확인한 내용입니다. 줄바꿈은 문서의 표시를 위해 조정했습니다. loopback only는 내 PC만 접속할 수 있다는 뜻입니다.


종료
cd /d C:\BOTS
"Stop BOTS.bat"
주의: 로컬 서버를 시작했다고 해서 외부 접속이나 동시접속 500명이 검증된 것은 아닙니다. 실제 계정 및 전투 테스트를 추가로 해야 합니다.

====================================================================

새 PC 설치 준비
02 / 처음부터 설치하는 경우


필수 프로그램
프로젝트 요구사항: Node.js 20 이상, JDK 8 이상(javac 포함), Python 3.10 이상, MariaDB 10.11 이상. 이 안내서에서는 Node.js 24, JDK 21, Python 3.12 및 MariaDB 10.11.15(프로젝트 기본 다운로드 버전)를 기준으로 합니다.
- Node.js: https://nodejs.org/en/download
- Java JDK: https://adoptium.net/ (JDK, Windows x64)
- Python: https://www.python.org/downloads/ (설치 중 PATH 추가)
- MariaDB: https://mariadb.org/download/


설치 확인 (새 CMD)
node -v
npm -v
java -version
javac -version
python --version
버전 번호가 전부 출력되어야 합니다. Node 오류가 나면 설치 여부와 PATH를 확인하고 CMD를 닫았다 다시 엽니다.


프로젝트 폴더 배치
원본 저장소: https://github.com/andreww4Real/bots-browser-port
권한이 확보된 프로젝트 파일을 C:\BOTS에 배치하고, 다음과 같은 구조인지 확인합니다.
C:\BOTS\
  Start BOTS.bat
  Start BOTS Public.bat
  Stop BOTS.bat
  runtime\server-stack.py
  runtime\acquire-mariadb.ps1
  server\install.sql
  server\dev-login\
  server\dev-channel\
  web\client.html
  web\src\
  assets\
Java 로그인/채널 서버, Node.js 웹 게이트웨이와 매치 서버, MariaDB가 함께 작동합니다. 별도의 bot.dat 또는 bout.dat 수정은 이 브라우저 클라이언트의 기본 실행 절차에 필요하지 않습니다.
주의: 원본 포트 코드의 AGPL-3.0 라이선스가 게임 리소스의 이용 및 배포 권한까지 부여하는 것은 아닙니다. 외부 운영 전 권리를 확인하세요.

====================================================================

MariaDB 설치 및 연결
03 / 자동 설치 또는 수동 설치 중 하나를 선택


A. 기본 자동 설치 (새 프로젝트)
CMD에서 실행합니다. 프로젝트에 포함된 설치 스크립트의 내용과 출처를 반드시 확인합니다.
cd /d C:\BOTS
powershell -File runtime/acquire-mariadb.ps1
기본 스크립트는 MariaDB 10.11.15 ZIP을 검증한 뒤 runtime\tools\mariadb 아래에 설치합니다. Windows 서비스 등록 없이 사용하는 구성입니다.
디지털 서명 오류가 나타나면 06쪽을 참고합니다. 백신 탐지 경고가 있으면 실행하지 않습니다.


B. 수동 설치 (현재 사용자 PC에서 사용한 경로)
MariaDB 공식 다운로드 페이지에서 다음 옵션을 선택합니다.
- 버전: 10.11.15 / 운영체제: Windows / 아키텍처: x86_64
- 패키지: ZIP (MSI 아님)
- 파일: mariadb-10.11.15-winx64.zip
공식 배포본과 체크섬을 확인하고 검사합니다. 문제가 없는 경우에만 C:\BOTS_DB에 압축을 풉니다.
mkdir C:\BOTS_DB
explorer C:\BOTS_DB
최종 경로 확인:
dir "C:\BOTS_DB\mariadb-10.11.15-winx64\bin\mariadbd.exe"
경로만 CMD에 입력하면 실행 오류가 납니다. 폴더는 explorer 또는 cd로 열어야 합니다.


수동 설치 경로 연결 및 최초 실행
cd /d C:\BOTS
set "BOTS_MARIADB_DIR=C:\BOTS_DB\mariadb-10.11.15-winx64"
"Start BOTS.bat"
첫 실행은 npm 라이브러리 설치, server\install.sql을 통한 초기 DB 생성, Java 소스 컴파일, 웹 서버 시작을 진행합니다. 자동 생성 DB를 사용할 경우 SQL을 수동으로 중복 가져올 필요가 없습니다.
주의: 기존 DB에 계정이 있다면 초기화 또는 덮어쓰기 전에 백업합니다. runtime\state\database는 삭제하지 않습니다.

====================================================================

게임 실행 및 서버 상태 확인
04 / 계정 생성부터 실제 플레이까지


계정 및 캐릭터
1. http://127.0.0.1:4173/register 에서 신규 계정을 등록합니다.
2. http://127.0.0.1:4173/ 에 접속하여 로그인합니다.
3. 캐릭터 이름과 유형을 선택하고 생성합니다. 오류 진단 시 영문/숫자 닉네임으로도 시도합니다.
4. 로비에 입장한 뒤 방을 생성하고 전투를 시작합니다.
5. 종료 후 로비 복귀, 다시 접속해 캐릭터 정보가 유지되는지 확인합니다.


구동 상태 및 포트 확인 (새 CMD)
cd /d C:\BOTS
python runtime/server-stack.py --status
netstat -ano | findstr :4173
netstat -ano | findstr :11000
netstat -ano | findstr :11002
netstat -ano | findstr :11003
netstat -ano | findstr :13306
상태 ready 및 LISTENING을 확인합니다. ESTABLISHED는 연결된 상태, TIME_WAIT는 종료된 연결의 정상적인 정리 과정일 수 있습니다.


서버 구성 및 포트
- 4173 TCP: 웹 클라이언트 및 게이트웨이 (브라우저 접속).
- 11000 TCP / 11010 UDP: 로그인 서버 (내부 전용).
- 11002 TCP / 11003 TCP / 11011 UDP: 채널·게임·게이트웨이 (내부 전용).
- 13306 TCP: MariaDB (내부 전용).
사용자 로그에서 11000, 11002, 11003, 13306의 LISTENING과 MariaDB의 ESTABLISHED를 확인했습니다.
로그에서 state ready가 확인되어도 캐릭터 생성, 전투와 같은 개별 기능이 정상이라는 보장은 없습니다.


브라우저 전체 화면
게임 하단 Fullscreen 버튼을 사용합니다. 와이드 패치를 적용한 경우 전투 하단의 와이드 토글을 켜고 Ctrl+F5로 최신 파일을 로드합니다.

====================================================================

데이터베이스 및 서버 관리
05 / 관리 페이지 사용, 직접 SQL 조회와 백업


웹 관리자 (권장)
서버 실행 상태에서 http://127.0.0.1:4173/config.html 접속.
- 계정: Accounts & Moderation - 생성, 검색, 비밀번호 재설정, 차단, GM 권한.
- 캐릭터: Progression & Character - 레벨 상한, 경험치 배율, 시작 재화.
- 상점/경제: Economy, Shop & Guilds - 가격, 재고, 거래 설정.
- 전투: Match & Combat, Sector Rates & Drops - 전투 규칙, 보상 및 드롭률.
관리 페이지에서 지원되는 항목은 SQL을 직접 변경하기 전에 이 기능을 사용합니다.


HeidiSQL 또는 MariaDB CLI
HeidiSQL: https://www.heidisql.com/
호스트 127.0.0.1, 포트 13306, DB bout_evolution(프로젝트 기본값), DB 사용자 및 비밀번호는 현재 서버 설정값 사용. 관리자 계정과 게임 계정은 구분됩니다.
CMD 직접 접속(실제 DB 계정이 root인 경우):
cd /d C:\BOTS_DB\mariadb-10.11.15-winx64\bin
mariadb.exe -h 127.0.0.1 -P 13306 -u root -p
비밀번호는 프롬프트에서 입력하고 채팅이나 로그에 공유하지 않습니다. 접속 후 SQL:
SHOW DATABASES;
USE bout_evolution;
SHOW TABLES;
실제 테이블과 컬럼을 확인 후 수정합니다. 현재 테이블 정의를 확보하지 않아 계정·아이템용 UPDATE 문은 임의 작성하지 않았습니다. 직접 변경 전 백업하고, 서버 캐시와 충돌하지 않도록 운영을 중지한 상태에서 관리자 절차에 따라 수정합니다.


실행 중 논리 백업
cd /d C:\BOTS
set "BOTS_MARIADB_DIR=C:\BOTS_DB\mariadb-10.11.15-winx64"
python runtime/backup-database.py
기본 백업 위치: C:\BOTS\runtime\state\backups\
중지 상태 백업: runtime\state\database 및 database-identity.json을 함께 보존합니다. 백업에는 비공개 계정 정보가 들어 있을 수 있습니다.

====================================================================

자주 발생하는 설치 오류
06 / Windows, PowerShell, Norton


node 명령어를 찾을 수 없음
Node.js 설치 및 PATH를 점검합니다. 설치 후 기존 CMD를 닫고 다시 열어 node -v와 npm -v를 실행합니다.
"C:\Program Files\nodejs\node.exe" -v
직접 실행은 되고 node -v만 실패하면 시스템 환경 변수 Path의 Node.js 경로를 확인합니다.


PowerShell: 파일이 디지털 서명되지 않았습니다
먼저 실행 정책을 확인합니다.
powershell -Command "Get-ExecutionPolicy -List"
MachinePolicy 또는 UserPolicy의 제한이 있다면 우회하지 말고 관리자에게 문의합니다. 본인 PC에서 스크립트 내용을 확인했고 신뢰할 수 있는 경우에만 해당 파일의 다운로드 차단 표식 해제를 고려합니다. 일반 Windows PowerShell에서 다음을 실행합니다.
cd C:\BOTS
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
Unblock-File -Path "C:\BOTS\runtime\acquire-mariadb.ps1"
.\runtime\acquire-mariadb.ps1
Process 범위는 현재 세션만 적용되며, Unblock-File은 해당 파일이 안전하다는 검증을 대신하지 않습니다. 차단 원인이 해결되지 않으면 공식 ZIP 방식으로 설치합니다.


Expand-Archive 액세스 거부 / Norton 차단
서버를 정상 종료하고 MariaDB 프로세스가 남았는지 확인합니다.
tasklist | findstr /i "mariadbd.exe mysqld.exe"
icacls "C:\BOTS\runtime\tools\mariadb"
출력이 없으면 해당 프로세스가 검색되지 않은 것입니다. 프로세스가 없는데도 이름 변경이 거부될 수 있습니다. Windows 권한과 Norton 보안 기록의 정확한 탐지명을 확인합니다.
주의: Norton을 끄거나 전체 폴더를 검사 제외로 등록하지 않습니다. 공식 파일도 탐지되면 중단하고 원인부터 확인합니다. 안전한 공식 ZIP이 있고 기존 폴더 권한만 문제라면 03쪽의 새 경로를 사용합니다.

====================================================================

연결 끊김 및 와이드 패치
07 / 실전 구동 및 화면 수정


Game connection is closed
로그인 후 캐릭터 생성 창에서 연결이 끊긴 사례가 있었습니다. 이후 사용자가 제공한 화면에서 전투 장면까지 표시된 것을 확인했지만 최초 오류의 정확한 원인은 확정하지 못했습니다.
1. 04쪽의 --status 및 포트를 확인합니다.
2. 캐릭터 생성/전투 오류를 재현한 후 서버 로그를 확인합니다.
dir /s /b C:\BOTS\runtime\*.log
가장 최근의 로그 파일을 메모장으로 열어 예외 메시지를 확인합니다. Chrome/Edge의 F12 - Console에서 빨간 오류를 확인합니다. 로그 공유 시 비밀번호나 인증 토큰은 제거합니다.
3. 서버가 작동 중이라면 임의의 포트 개방, DB 재설치 또는 계정 데이터 삭제를 먼저 하지 않습니다.
4. 네트워크 문제 진단 시 문서에 명시된 WebSocket 모드로 비교할 수 있습니다. 기존 서버를 종료하고 동일 CMD에서 다음을 실행합니다.
cd /d C:\BOTS
set "BOTS_MARIADB_DIR=C:\BOTS_DB\mariadb-10.11.15-winx64"
set BOTS_DISABLE_WEBRTC=1
"Start BOTS.bat"
이는 WebRTC 진단용이며 모든 연결 오류를 해결한다는 의미는 아닙니다.


와이드 패치 적용 (선택)
이전 대화에서 제작한 BOTS_Widescreen_Patch.zip을 이용합니다.
1. Stop BOTS.bat 실행 및 브라우저 게임 탭 종료.
2. 기존 C:\BOTS\web 폴더 백업.
3. 패치 ZIP의 web 폴더를 C:\BOTS에 복사하고 덮어쓰기.
4. 01쪽 명령으로 서버 재실행 후 Ctrl+F5.
5. 전투 시작 후 Fullscreen 버튼 및 와이드 켜짐/꺼짐 버튼 확인.
수정 파일은 client.html, src\client.js, src\client.css, src\sector.js, src\wide-viewport.js입니다. 메뉴는 기존 비율을 유지하고 3D 전투 화면만 가로 확장합니다.
주의: 패치의 문법 및 모의 크기 변경 테스트는 통과했지만 실제 전체 게임 렌더링은 미검증입니다. 이상이 있으면 와이드를 끄거나 백업 파일로 복원하세요.

====================================================================

외부 공개 서버 운영 점검
08 / 로컬 테스트 성공 후에만 진행


공개 모드 실행
로컬 테스트 및 데이터 백업 후 기존 서버를 종료합니다.
cd /d C:\BOTS
"Stop BOTS.bat"
set "BOTS_MARIADB_DIR=C:\BOTS_DB\mariadb-10.11.15-winx64"
"Start BOTS Public.bat"
공개 모드는 웹 게이트웨이의 외부 바인딩을 활성화하며 Java 서버와 DB는 내부 주소에 유지합니다. 기본 test/test 계정은 공개 모드에서 사용하지 않습니다.


인터넷 연결 준비
- 운영 권한을 확인합니다. 공인 접속 가능 여부와 NAT/CGNAT를 확인합니다.
- HTTPS 리버스 프록시(Caddy, Nginx 등)로 접속을 제공하고 WebSocket 전달을 지원하도록 설정합니다. 4173을 인터넷에 직접 공개하기보다 프록시만 공개하며 내부 포트는 방화벽으로 제한합니다.
- 내부 11000, 11002, 11003, 11010, 11011, 13306은 인터넷에 개방하지 않습니다.
- WebRTC 필요 시 BOTS_ICE_SERVERS에 본인 STUN/TURN 설정을 사용합니다. BOTS_ALLOWED_HOSTS는 허용 호스트를 제한하는 용도이며 신뢰 프록시 설정을 확인합니다.
- 관리자 페이지는 로컬에서만 사용하고 관리자 토큰 및 DB 비밀번호를 외부에 노출하지 않습니다.


정상 운영 체크
[ ] 로컬에서 로그인, 캐릭터 생성, 로비, 게임방, 전투, 정상 종료
[ ] 다른 네트워크의 사용자가 접속하여 동시 플레이
[ ] 캐릭터·아이템·재화 저장 및 재로그인 검증
[ ] 오류 로그 확인, 백업 및 복원 시험
[ ] 부하 테스트 및 장시간 운영 테스트 (500명 목표는 아직 미검증)


참고
프로젝트: https://github.com/andreww4Real/bots-browser-port
MariaDB: https://mariadb.org/download/
PowerShell 정책: https://learn.microsoft.com/ko-kr/powershell/
자료 기준: 프로젝트 README 및 사용자가 제공한 실제 로그/화면. 공개 서버의 보안 설정과 외부 접속 및 동시접속 성능은 실제 환경별 검증이 필요합니다.


## 원작자 및 개발,원본소스코드 저작권

원작자:Andrew (andreww4Real)
원작자소스코드:[(https://github.com/andreww4Real/bots-browser-port?utm_source=chatgpt.com)](https://github.com/andreww4Real/bots-browser-port)
한글화 및 모든 작업:ChatGpt자동화 코딩

