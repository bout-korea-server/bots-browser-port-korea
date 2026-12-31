# BOTS Browser Port Korea,Bout korea,Bots korea,Bout eagle,Bots acclaim,바우트 한국,바우트코리아,바우트 웹싸이트
Bout eagle, Bout cheetah, bout evolution, bout acclaim,t-bot, T-bot, ohkabots,ohka bots,bots acclaim,bot acclaim,bout korea,bout kr,bout web,bouthomepage,
## 바우트 한국어 웹게임 프로젝트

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

추억의 온라인 게임 바우트(BOTS)를
브라우저에서 즐길 수 있도록 개선하는
비공식 한국어 프로젝트입니다.
바우트클래식, 바우트한국서버,바우트한국,봇츠한국서버,봇츠웹서버,바우트웹서버,바우트 홈페이지,봇츠 홈페이지
봇츠온라인,바우트이글,바우트 이글,오카봇츠,오카 봇츠

## 설치 파일
Node.js 20+ (tested on Node 24)
Java JDK 8+ with javac (tested on OpenJDK 21)
Python 3.10+
MariaDB 10.11+ (or MySQL-compatible server):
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

원인:마리아 DB백신 오감지 및 미설치(예외및 복원후 다시 설치)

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

## 원작자 및 개발,원본소스코드 저작권

원작자:Andrew (andreww4Real)
원작자소스코드:[(https://github.com/andreww4Real/bots-browser-port?utm_source=chatgpt.com)](https://github.com/andreww4Real/bots-browser-port)
한글화 및 모든 작업:ChatGpt자동화 코딩

