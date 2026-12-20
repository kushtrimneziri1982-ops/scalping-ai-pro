# Scalping AI PRO — versioni 0.1
Projekt i veçantë Node.js (22+), i destinuar për GitHub + Railway. Nuk modifikon Crypto Signal AI. Nuk ka varësi npm me pagesë.

## Çfarë funksionon
- Burimet publike Binance **USD-M Futures LIVE**, jo Spot dhe jo Demo: lista e perpetual USDT, çmimet, vëllimi, qirinjtë e mbyllur, depth, funding, open interest dhe mark price.
- Zgjedhja e 8 çifteve më likuide (konfigurueshme 1–20), çdo 120 sekonda. Lista më e gjerë e tregut shfaqet në panelin OWNER. Kjo nuk është skanim i plotë i të gjitha çifteve për çdo cikël.
- Multi-timeframe 1m/3m/5m/15m/1h, EMA, RSI, MACD, ATR, VWAP i lëvizshëm, vëllim, modele bazike qirinjsh, BOS / sweep / FVG si heuristika, taker-volume delta dhe snapshot order-book imbalance.
- Sinjale eksperimentale LONG / SHORT / WAIT; score i nënshkruar, nivele potenciale Entry, SL, TP1–3. Sinjalet nuk janë urdhra. Nëse të dhënat kritike mungojnë: WAIT.
- RSS zyrtar Federal Reserve (vetëm lajme makro, pa sentiment AI). Nëse burimi dështon, shfaqet UNAVAILABLE.
- Lexim opsional i llogarisë reale Binance me API key/secret vetëm në server.
- OWNER privat dhe abonentë me autorizim të kontrolluar në server. Abonentët as nuk shohin dhe as nuk përdorin endpoint-et private të llogarisë.
- FREE: 3 sinjale në ditë, 15 minuta vonesë; BASIC: 15 sinjale/ditë; PRO/ELITE: pa limit ditor. PRO/ELITE shohin lajme dhe order flow. Kufijtë përdorin ditën UTC. Të dhënat e abonentëve përmbajnë vetëm sinjale të publikuara me kohën e publikimit; nuk tregojnë nëse niveli mbetet i vlefshëm.
- Administratori krijon/bllokon abonentë, cakton kohëzgjatje, ndryshon çmimet e paketave. Abonimet aktivizohen manualisht; nuk ka pagesa online.
- Konfigurim i ruajtur privat: leverage x1, x2, x3, x5, x10; nominal 10 USDT fillimisht; kufi i synuar 10% humbje ditore.

## Kufizim kritik
Ky është themeli (v0.1), jo një robot tregtimi i gatshëm. **Tregtimi automatik/manual, ndryshimi real i leverage, max daily loss enforcement, SL/TP në bursë dhe emergency close NUK janë implementuar.** Emergency Stop ruan vetëm bllokimin e funksioneve që ende nuk ekzistojnë; nuk mbyll pozicione. Asnjë kërkesë për urdhër nuk dërgohet. Nuk ka të dhëna Demo ose çmime të sajuara në aplikacion. Testet përdorin vetëm fixtures të kontrolluara.
Kërkohen faza të tjera për: backtest pa lookahead, performance, WebSocket/order reconciliation, stop-loss real, kontroll filtrash sasie dhe notional, timestamp, mbrojtje nga porositë e dyfishta, kufi humbjeje, rikuperim pas restartit, strategji shtesë, lajme crypto, on-chain/likuidime, ML, njoftime, pagesa dhe auditim sigurie. ELITE për momentin ka të njëjtën thellësi sinjali si PRO.

## Instalimi me Railway
1. Nxirre ZIP në një folder të ri; krijo një repository privat GitHub **scalping-ai-pro**. Ngarko përmbajtjen e folderit, jo projektin e vjetër. Skedarët e env me vlera reale nuk ngarkohen në GitHub.
2. Në Railway: New Project → Deploy from GitHub repo → zgjidh repo-n e re. Start command: `npm start`. Healthcheck: `/health`.
3. Vendos në Railway Variables: `OWNER_EMAIL`, `OWNER_PASSWORD` (min. 12 karaktere, unike), `SESSION_SECRET` (rastësor, min. 32 karaktere). Mos përdor vlerat shembull. Secrets duhet të mbeten private. `SECURE_COOKIE=true` në HTTPS.
4. Përdor një persistent Volume dhe vendos `DATA_DIR` te path-i i montuar. Kjo është e nevojshme që abonimet dhe konfigurimi të mos humben kur Railway ristarton. Programi mbështet vetëm një instancë; nuk ka DB të shpërndarë.
5. Gjenero domain-in e projektit. Hyr me kredencialet OWNER; shiko statusin e të dhënave. Verifiko nëse Binance e lejon trafikun nga rajoni i serverit, pa anashkaluar kufizimet e shërbimit.
6. Vetëm më pas, opsionalisht vendos `BINANCE_API_KEY` dhe `BINANCE_API_SECRET` te Railway Variables (API e dedikuar, e kufizuar me lexim, pa withdrawal). Mos i dërgo në chat. Shko te Tregtimi & rreziku → Kontrollo API-n LIVE. Ky version përdor vetëm GET.
7. Mos e shpërnda publikisht pa verifikuar sigurinë, licencat e të dhënave dhe kërkesat ligjore për abonimet. Nuk ka reset të fjalëkalimit ose 2FA ende.

## Lokalisht
Node.js 22+.
```bash
cp .env.example .env
# Ndrysho vlerat e shembullit; SECURE_COOKIE=false vetëm për HTTP lokal.
node --env-file=.env server-future.js
```
Hape http://localhost:3000. Testet: `npm test`.

## Dokumentacioni i burimeve
- Binance market data: https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data
- Binance account API: https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account
- Federal Reserve RSS: https://www.federalreserve.gov/feeds/feeds.htm

Nuk garantohet fitim. Çmimet e API-ve dhe infrastruktura mund të ndryshojnë. Strategjitë dhe pragjet janë eksperimentale, jo të kalibruara.
