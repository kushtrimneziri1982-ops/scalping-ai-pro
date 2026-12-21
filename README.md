# Scalping AI PRO — versioni 0.16.0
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

---

# Përditësimi v0.2 – Risk Engine + kontroll i urdhrave
Ky seksion zëvendëson listën e kufizimeve të v0.1 vetëm për funksionet e përshkruara këtu.

## Çfarë është e re
- Lexim i historikut ditor të të ardhurave USDT, komisioneve, funding dhe PNL nga llogaria reale. Përdoret një vlerësim konservativ i kapitalit (minimumi i wallet aktual, wallet i rindërtuar në fillim të ditës UTC dhe available balance).
- Llogaritje e humbjes së realizuar neto, PNL të parealizuar negativ, kufirit ditor (10% si default) dhe buxhetit të mbetur.
- Kufiri shtesë për një tregtim (default i propozuar 1%, konfigurueshëm 0.1–2%), Risk/Reward neto minimum 1.5 si default dhe spread maksimal 0.2% si default. Vlerat janë pragje eksperimentale, jo garanci.
- Preview manual për LONG/SHORT, me sasi të rrumbullakosur sipas filtrave të kontratës, çmime nga bid/ask dhe mark price, komisionin real, minimumin e notional dhe leverage bracket. Nuk rrit notional ose leverage automatikisht. Notional 10 USDT mbetet 10 USDT edhe me x5/x10; ndryshon vetëm marzhi i vlerësuar.
- Vlerësohet një skenar slippage prej 0.1% në hyrje dhe dalje; nuk është kufi real i rrëshqitjes së çmimit. Funding i ardhshëm dhe boshllëqet e tregut mund të rrisin humbjen.
- Nëse ka ndonjë pozicion aktiv ose ndonjë urdhër normal/conditional në llogari, preview bllokohet për të mos shtuar ekspozim. Bllokon gjithashtu të dhënat e mangëta, spread të lartë, sasi nën minimum, kapital/marzh të pamjaftueshëm, vlerësim joplotë të riskut ose SL/TP të pavlefshme.
- Auto-preview, OFF default: vetëm kontrollon automatikisht kandidatin e fortë nga skaneri ekzistues dhe regjistron rezultatin, maksimalisht një kandidat për cikël. Nuk dublon të njëjtin kandidat/qiri të mbyllur. Pas ndryshimit të risk settings, auto-preview ndalet dhe kërkon riaktivizim.
- Historiku i kontrolleve manuale dhe automatike (500 evente, të fundit 100 të dukshme) ruhet në Volume. Nuk përmban tregtime të ekzekutuara. Abonentët nuk kanë akses në këto endpoint-e.
- Emergency Stop ndalon auto-preview. Nuk anulon urdhra apo mbyll pozicione.
- Migrimi ruan abonentët, sinjalet, konfigurimet dhe çmimet e mëparshme. Duhet që Railway Volume të jetë i montuar te /data dhe DATA_DIR=/data.

## Siguria dhe kufizimet
Versioni **0.2.0 nuk dërgon urdhra**. Të gjitha kërkesat private në motorin e ri janë GET. Mos e aktivizo Enable Futures në API Key. Përdor një çelës read-only, prefero kufizim në IP të besuar. Lidhja e suksesshme me API private dhe kushtet gjeografike duhet të verifikohen në llogarinë tënde; nuk testuam endpoint-et e reja me kredenciale reale.
Daily loss është **vlerësim paraprak në UTC**, jo garantim apo ekzekutim i një kufiri humbjeje. Llogaritja bllokohet kur ka >=1000 rekorde (mund të jetë historik i pagjenuar), kur ka ndryshime të tjera monetare jo-USDT ose kur baza e kapitalit nuk verifikohet. Nëse kapitali u depozitua vetëm sot, mund të jetë e nevojshme të pritet dita e re UTC për një bazë pozitive. Modeli nuk përpunon llogari multi-assets me të ardhura jo-USDT. Nuk kemi vlerësim të saktë të likuidimit, urdhra mbrojtës në bursë, backtesting të strategjisë aktuale, reconciliation apo kontroll të vazhdueshëm të pozicioneve. Këto janë parakushte për fazën e ekzekutimit live.


---

# Përditësimi v0.2.1 — çmimet Futures të pavarura nga analizat
- Serveri lexon masivisht çmimin e fundit të Futures nga `GET /fapi/v2/ticker/price` çdo 2 sekonda (një kërkesë për të gjithë çiftet). Nuk përdor Binance Spot, API private apo burime me pagesë për këtë proces.
- Paneli OWNER lexon vetëm cache-n e serverit çdo 3 sekonda kur faqja është aktive. Çmimet mund të mos ndryshojnë në çdo cikël nëse bursa nuk raportoi tregtim të ri; latenca e rrjetit mund ta zgjasë ciklin.
- Çdo çmim kontrollohet edhe sipas timestamp-it të tij në bursë; kuotimet mbi 15 sekonda nuk shfaqen si LIVE. Gabimet e burimit tregohen dhe çmimet e vjetra fshihen nga kolona.
- Skanimi teknik, Order Flow i skanerit dhe publikimi i sinjaleve mbeten në ciklin ekzistues (120 sekonda default). Volumi dhe ndryshimi 24h përditësohen në nisjen e skanimit, me kohën e tyre të veçantë.
- Nuk ndryshohen çmimet historike Entry/SL/TP të sinjaleve. Ky version mbetet pa ekzekutim real.

---

# Përditësimi v0.3.0 – Backtest historik (vetëm OWNER)
Motor i pavarur i simulimit, pa përdorur API private, balance reale ose urdhra.
- Të dhënat: Binance Futures USD-M perpetual, qirinj 1m të mbyllur me OHLCV dhe taker buy volume; agregim në qirinj të plotë 5m, 15m dhe 1h, 230 orë warmup si dhe historiku funding/mark price. Historiku me boshllëqe refuzohet. Përdoren filtra aktualë të kontratës si përafrim i filtrave historikë.
- Strategjitë me parametra fiks: Smart Money + Trend (score OHLCV ≥ 0.45 në vlerë absolute dhe konfirmim në 3 timeframe, BOS/sweep/FVG, EMA, RSI, MACD, VWAP, pattern e delta); Breakout + Volum (BOS 5m me volum ≥1.5× mesatarja dhe konfirmimin e trendit/flow); Mean Reversion (regjim jo trend 1h, sweep 5m, RSI ≤35 ose ≥65 dhe qiri në drejtimin përkatës).
- SL/TP përkatës: 1.5/3, 1.5/3 dhe 1.25/2.5 × ATR 5m. Hyrje në hapjen e minutës pas mbylljes së qiriut sinjalizues, me slippage në drejtim të pafavorshëm; dalje me SL, TP, pas 60 minutash ose në fund të mostrës. Nëse SL dhe TP preken në të njëjtën minutë, SL ka përparësi; boshllëqet në stop përdorin çmimin më të keq të hapjes. Nuk simulohen likuidimet ose radhët e order book.
- Kapitali virtual i pavarur për çdo strategji; x1, notional i pandryshuar, një pozicion njëherësh. Komisioni dhe slippage për çdo anë janë supozime të ndryshueshme, jo komision real i llogarisë. Funding paguhet/merret sipas ngjarjeve historike kur pozicioni është i hapur; në minutë me kohë dalje të paqartë, krediti nuk supozohet. Kontroll paraprak virtual: minimumi i kontratës, kapitali i disponueshëm, reward/risk pas kostove ≥1, risk ≤2% i kapitalit për pozicion dhe humbje ditore e realizuar e kufizuar paraprakisht në 10% të kapitalit të fillimit të ditës UTC. Gap-et, funding dhe slippage virtual mund të tejkalojnë kufijtë; nuk janë garanci.
- Periudhat 7/14/30 ditë të plota, deri në orën e fundit UTC të mbyllur. Rezultatet për të gjithë kampionin, për 70% fillestare dhe 30% fundore në simulime të pavarura, me kapital të rifilluar. Nuk është optimizim automatik; parametrat mbeten fiks. Numri i tregtimeve, fitoret, PNL neto, kthimi, profit factor, komisionet, funding, drawdown i vlerësuar nga ekstremet e minutës dhe bllokimet para hyrjes. Profit factor i pacaktuar kur nuk ka humbje.
- Endpoint-et POST/GET /api/owner/backtest janë vetëm për OWNER, me CSRF për POST. Vetëm një job i kufizuar njëherësh; progresi me polling. Rezultati i fundit i përfunduar ruhet në state.json. Pas restart-it job-i aktiv duhet rifilluar; rezultati i përfunduar ruhet nëse Volume është montuar.
- Skaneri LIVE dhe refresh i çmimeve mbeten të pandryshuar. Backtesting nuk mund të rikrijojë order book, spread real, OI, likuidime, lajme ose të dhëna on-chain të së kaluarës. Strategjitë historike janë proxy të veçanta, jo kopje e plotë e sinjaleve LIVE. Nuk ka pretendim për fitim ose gatishmëri për tregtim real.

## Testi fillestar me të dhëna reale
DOGEUSDT, 13.12.2026 22:00 UTC – 20.12.2026 22:00 UTC (10 080 qirinj 1m të testimit, pa warmup), kapital virtual 100 USDT, notional 10 USDT, komision 0.05% dhe slippage 0.1% për anë. Smart Money + Trend: 44 tregtime, PNL neto −1.6005 USDT; Breakout + Volum: 27, −1.1241 USDT; Mean Reversion: 4, −0.0963 USDT. Në kontrollin fundor 30% përkatësisht −0.3838, −0.2759 dhe +0.0179 USDT (vetëm një tregtim për Mean Reversion). Ky kampion i shkurtër nuk provon as përfitueshmëri as mungesë të përfitueshmërisë në tregje të tjera. Nuk është rezultat i tregtimit real.

---

# Përditësimi v0.4.0 — krahasim i strategjive eksperimentale
Tre strategjitë e v0.3 mbeten identike si kontroll (pozicionet, kostot, rregullat e hyrjes dhe daljes). Tre variante të reja:
- Trend Pullback: trend 1h/15m (EMA21/50, drejtim teknik), tërheqje deri pranë EMA21 në 5m, qiri konfirmues dhe delta në drejtimin përkatës.
- Breakout Retest: BOS i konfirmuar me volum, rikthim pranë nivelit të thyer brenda 3 qirinjve të mbyllur 5m, konfirmim në trend dhe delta. Nuk përdoret qiri i ardhshëm për konfirmim.
- Range Reversal: regjim jo-trend 1h/15m, sweep, RSI i zgjeruar dhe qiri me konfirmim.
- Volatiliteti 5m duhet të jetë mbi pragun 0.07% dhe të paktën 1/3 e kostos së supozuar vajtje-ardhje; maksimumi 2%. Qiri me diapazon mbi 3 ATR refuzohet. Hyrje refuzohet kur çmimi në minutën pasuese është më larg se 0.5 ATR nga çmimi sinjalizues.
- SL/TP fillestar: 1.5/4 ATR për trend/retest, 1.25/3.5 ATR për range. Reward/risk neto paraprak minimal 1.2. Koha maksimale 120/120/90 minuta. Kur qiriu 1m mbyllet në +1R, përpiqet të ngrejë stop-in pranë break-even pas kostove të supozuara, përfshirë funding negativ të ndodhur. Në +1.5R, trailing 1.5 ATR fillestar; ndryshimi aktiv vetëm në minutën pasuese. Stop-i nuk kthehet në drejtim më të keq. Rrumbullakimi sipas tick, gap, funding dhe slippage real mund të japin humbje edhe me ndalesë BE. Nuk simulon trailing urdhra realë në bursë.
- Detaje diagnostikuese: PNL bruto i tregtimeve të realizuara para kostove të modeluara, komisione, ndikim i slippage, funding, fitimi/humbja mesatare, LONG/SHORT dhe arsyet e daljes. PNL bruto minus slippage minus komision plus funding = PNL neto. Kjo nuk është një backtest i veçantë pa kosto, sepse kostot ndikojnë në filtrimin e tregtimeve.
- Data fundore opsionale UTC (dita e zgjedhur përjashtohet; maksimumi rreth një vit më parë); ruhet forma në browser. Segmentet 70%/30% nuk janë të pavarura nëse të njëjtat periudha janë shqyrtuar më parë. Nuk ka optimizim automatik ose përzgjedhje automatike të fituesit.
- Vetëm simulim historik, pa ndryshuar motorin LIVE, bilancin, abonentët, API private apo urdhrat. Nuk janë shtuar historiku order book, OI, lajmet apo likuidimet. Të gjitha strategjitë janë eksperimente pa garanci fitimi.

## Rezultatet lokale V4, të dhëna reale historike
Periudhë 20.11.2026 22:00 UTC – 20.12.2026 22:00 UTC, kapital virtual 100 USDT, notional 10 USDT, komision 0.05% dhe slippage 0.1% për anë. Origjinalet riprodhuan rezultatet e v0.3. PNL neto në USDT për DOGE / XRP:
- Smart Money + Trend: −4.1824 / −4.5915.
- Breakout + Volum: −2.8570 / −2.7721.
- Mean Reversion: −0.5885 / −0.8652.
- Trend Pullback V4: −0.6407 (62 tregtime) / −0.5920 (54).
- Breakout Retest V4: −0.6533 (17) / +0.0438 (18).
- Range Reversal V4: −1.0134 (36) / −0.9911 (38).
Kontrolli i fundit i Retest XRP: +0.0082 USDT. Kjo periudhë ishte shqyrtuar me versionin paraardhës dhe nuk është provë e pavarur për V4. Mostra e Retest është shumë e vogël dhe rezultati nuk është fitimprurësi e verifikuar.

---

# Versioni 0.5.0 — Testim në grup dhe kosto
Tre strategji origjinale dhe tri të V4 ruhen si pikë krahasimi. Dy hipoteza të reja me timeframe më të gjatë:
- Pullback 15m: EMA21/50 e drejtimit 1h dhe 15m, kthim pranë EMA21, mbyllje e qiriut 15m, delta dhe RSI. SL/TP 1.6/3.6 ATR të 15m; maximum 360 minuta.
- Breakout 1h: qiri i mbyllur 1h me BOS, trend, volum ≥1.3× dhe delta, konfirmim drejtimi 15m. SL/TP 1.5/3.5 ATR të 1h; maximum 720 minuta.
- Të dy variantet kërkojnë ATR/çmim ≥0.15%, objektiv bruto ≥4× koston e supozuar vajtje-ardhje dhe raport neto paraprak reward/risk ≥1.3. Qirinjtë me diapazon mbi 3 ATR, lëvizje shumë të mëdha dhe hendek në hyrje refuzohen. Stop dinamik si V4 pas mbylljes së minutës. Nuk është garanci për uljen e riskut ose fitim.

Modaliteti "Testim në grup" merr 1–2 çifte, dy periudha të njëpasnjëshme (7/14/30 ditë secila) dhe 3 skenarë slippage (0.5×, 1×, 2×) me komision të pandryshuar. Baza >0 dhe ≤0.5%. Shkarkon historikun një herë për çift dhe ripërdor frames për skenarët. Çdo rast/strategji fillon me kapitalin e vet; PNL e mbledhur është shuma e simulimeve, jo kthim i një portofoli të vetëm. 30% fundore e çdo intervali ritestohet me kapital të veçantë. Ndryshimi i kostove prek edhe filtrat e hyrjes; skenarët nuk janë identikë në tregtime.

Filtri kërkimor shënon "NUK KALON FILTRIN" nëse PNL e mbledhur bazë ose stres është negative. Për t'u shënuar kandidat për teste shtesë, kërkohen të paktën 50 tregtime bazë gjithsej, ≥10 në çdo rast bazë/stres, çdo rast dhe çdo 30% fundore pozitive në bazë/stres. Në rast mungese mostre shënon "MOSTËR E PAMJAFTUESHME". Këto janë pragje të zgjedhura për kërkim, jo kritere të verifikuara për gatishmëri live. Asnjë strategji nuk aktivizohet automatikisht.

Procesi në server është një job njëherësh, vetëm OWNER. Nëse serveri riniset gjatë testit, nuk paraqitet job-i i vjetër si i ri; testi duhet rifilluar. Ruhet rezultati i fundit i përfunduar. Mesazhet e ndërprerjes së lidhjes me panelin janë të ndara nga rezultati i job-it. Nëse një burim historik mungon ose funding nuk është i plotë, job-i refuzohet. Historia e order book, news, OI, likuidimeve, mark-price candles, fill real dhe slippage real mbeten jashtë këtij modeli.

## Provë lokale me qirinj realë
DOGEUSDT dhe XRPUSDT, dy dritare 7-ditore 06–13 dhe 13–20 tetor 2026 UTC, kapital 100 USDT i pavarur për rast, notional 10, komision 0.05% dhe slippage 0.05/0.1/0.2% për anë. Katër raste për strategji/skenar. V5 Pullback 15m: PNL e mbledhur bazë +0.5840 USDT (21 tregtime, 4/4 raste pozitive); stres +0.0237 USDT (10 tregtime, 2/4 raste pozitive); 30% fundore stres −0.1210. Mostra nuk mjafton. Asnjë strategji nuk kaloi filtrin. Të gjitha rezultatet e tjera kishin PNL të mbledhur bazë negative. Nuk është provë për fitim real.

---

# Versioni 0.6.0 — Konfirmimi 4h dhe validim më i gjerë historik
Tetë strategjitë e V5 mbeten pikë krahasimi pa ndryshuar rregullat. Dy hipoteza të reja:
- Breakout 1h + Trend 4h: ruan sinjalin dhe rregullat SL/TP/hold të Breakout 1h të V5; lejon hyrjen vetëm kur ka konfirmim drejtimi nga EMA20/50 e 4h dhe çmimi, me diferencë EMA ≥0.5 ATR të 4h.
- Breakout 4h: mbyllja e qiriut 4h përtej maksimumit/minimumit të 20 qirinjve të mëparshëm, trend 4h, volum ≥1.3×, delta, konfirmim 1h dhe trup qiriu ≥0.4 ATR. SL/TP 1.4/3.5 ATR të 4h; kohë maksimale 24h, reward/risk neto ≥1.3, objektivi bruto ≥4× kostot e supozuara. Këta janë parametra fiks eksperimentalë, jo parametra të optimizuar.
- Qirinjtë 4h agregohen vetëm në intervale të plota të orës UTC. Treguesit përdorin 56 qirinj 4h të mbyllur. EMA50 dhe ATR14 në 4h kanë këtë warmup të kufizuar; për 5m/15m/1h warmup-i i mëparshëm nuk ndryshon. Asnjë qiri i ardhshëm nuk lejohet në sinjal. Ekzekutimi virtual fillon në minutën pas sinjalit.
- Testim në grup: 2 ose 4 periudha × 7/14/30 ditë për çift (maksimum 120 ditë, 2 çifte). Shkarkimi dhe llogaritja e frames ripërdoren midis skenarëve të kostove. Funding historik me deri 6 faqe dhe verifikim të vazhdimësisë. Burimet e tjera historike mbeten të njëjta.
- Kthimi mesatar normalizohet sipas kapitalit të çdo rasti, jo duke e konsideruar totalin si fitim të një portofoli të vetëm. Tregohet rasti me PNL më të dobët, minimumi i tregtimeve dhe numri i segmenteve 30% që rezultojnë pozitive. Filtri kërkimor i V5 mbetet i njëjtë; nuk zgjedh strategji për tregtim real.
- Pamja tregon intervalin UTC të planifikuar para nisjes, numrin e periudhave dhe rezultatet e tyre. Data fundore e zgjedhur është ekskluzive në 00:00 UTC. Parametrat e formës ruhen lokalisht.
- Testet mund të zgjasin disa minuta, veçanërisht 120 ditë × 2 çifte; mund të konsumojnë burimet e hostimit. Asnjë pozicion real, ndryshim API key, apo pagesë nuk kryhet nga ky modul.

## Prova lokale V6 me qirinj realë
BTCUSDT dhe ETHUSDT, 25.07.2026 00:00 – 22.08.2026 00:00 UTC. Katër periudha 7-ditore për secilin çift (8 raste), kapital 1000 dhe notional 100 USDT për rast, komision 0.05% dhe slippage bazë 0.1% për anë.
- Breakout 1h V5: PNL i mbledhur bazë +0.0184 USDT (10 tregtime), stres −1.8425 USDT.
- Breakout 1h + Trend 4h V6: bazë +1.3794 USDT (6 tregtime), stres −1.8425 USDT.
- Breakout 4h V6: bazë +3.0700 USDT (3 tregtime, vetëm 1 nga 8 raste pozitive), stres +2.9256 USDT.
Asnjë strategji nuk kaloi filtrin. Mostra e vogël dhe mungesa e qëndrueshmërisë ndërmjet rasteve nuk provojnë avantazh tregtimi. Nuk është test i ekzekutimit real.


## v0.7.0 — Laboratori LIVE, matje prospektive

Rezultatet e v0.6 për BTC/ETH, 24 qershor–22 tetor 2026, nuk dhanë
strategji që e kaloi filtrin. Ky version nuk optimizon më parametrat e
backtest-it mbi të njëjtat periudha. Të 10 strategjitë ruhen të pandryshuara.
Moduli i ri është OWNER-only, OFF në instalim të parë dhe kontrollohet
me Aktivizo/Ndalo mbledhjen. Përdor vetëm të dhëna publike; nuk dërgon
urdhra, nuk përdor bilancin dhe nuk ndryshon lejet në Binance.

### Burimet dhe përkufizimet

- Çdo minutë, fotografi REST e 20 niveleve të para të order book për
  BTCUSDT/ETHUSDT; vlera USDT, bid/ask, spread relativ ndaj mesit, imbalance
  (bidUSDT-askUSDT)/(bidUSDT+askUSDT). Nuk identifikon individë apo urdhra
  të fshehur, nuk mat book-un e plotë dhe një snapshot nuk zbulon spoofing.
- Open Interest në njësi të monedhës dhe ndryshimi % kundrejt matjes së
  mëparshme jo më të vjetër se 2 minuta; funding i publikuar, mark/index,
  koha e funding-ut pasues. Kur burimi është i vjetruar, fusha mbetet null.
- CVD me bazë 60 qirinj të mbyllur 1m (sum(2*takerBuyBase-volume)), jo një
  stream i çdo trade dhe jo CVD i gjithë historikut; volum total dhe taker
  buy %. Kontrollohen vazhdimësia, mbyllja dhe kohët e qirinjve.
- Pearson i 60 kthimeve logaritmike 5m BTC/ETH me kohë të njëjta. Nuk
  provon shkakësi, parashikim apo korrelacion me të gjitha monedhat.
- WebSocket publik i Binance me rrugëzim /market për @forceOrder dhe
  @markPrice@1s si heartbeat. Vlera e marrë: z (sasi e ekzekutuar) * ap
  (çmim mesatar). SELL = likuidim LONG, BUY = likuidim SHORT. Feed-i
  është i kampionuar (jo çdo likuidim); mund të ketë nënnumërim, dublikata,
  boshllëqe në rrjet. Matja e dritares 60s shfaqet vetëm kur heartbeat
  është i vazhdueshëm të paktën një minutë. Zero nënkupton asnjë
  ngjarje të marrë në dritare, jo mungesë likuidimesh në treg.
- Federal Reserve RSS (ekzistues) dhe BLS (RSS treguesit kryesorë, Atom CPI dhe punësimi, shtuar), kontroll çdo
  ~15 minuta; tituj, koha e publikimit, koha e parë e vëzhgimit. Nuk
  kanë sentiment AI, kalendar të plotë makro, lajme të gjithë kriptove,
  on-chain ose të dhëna premium. Kalendar zyrtar: https://www.bls.gov/schedule/
- Burimet: https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data
  dhe https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-market-streams/Important-WebSocket-Change-Notice
  ; https://www.bls.gov/feed/ . Disponueshmëria në Railway duhet
  verifikuar nga pronari; një lidhje publike nuk provon leje tregtimi.

### Matja e sinjaleve (jo tregtim real apo strategji e 11-të)

Regjistrohen vetëm sinjalet LONG/SHORT të reja për BTC/ETH kur ato janë
pjesë e skanimit normal të tregut, pas aktivizimit. Nuk importohen sinjalet
e vjetra. Identiteti: simbol + mbyllja 5m (një regjistrim). Nëse skaneri
jep WAIT, nuk krijohet rast. Bashkëngjiten, kur janë të disponueshme,
matja e fundit e laboratorit e marrë përpara sinjalit dhe deri katër
tituj makro të parë më parë brenda 24 orëve. Të dhënat e reja nuk
ndryshojnë formulën ekzistuese të skanerit dhe nuk gjenerojnë vetë
sinjale të reja: mbledhim evidencë për analizë të mëvonshme.

Hyrje virtuale: hapja e minutës së plotë pas regjistrimit, me slippage
të pafavorshëm. Nëse hyrja është jashtë intervalit SL–TP2, përjashtohet.
SL/TP2 fiks në sinjal; kur preken të dy brenda një minute, SL i pari.
Gap negativ në SL: hapja më e pafavorshme. Dalje pas 60 minutash
nëse nuk është prekur SL/TP. Vetëm qirinj të mbyllur e të vazhdueshëm.
Komision i supozuar 0.05% dhe slippage 0.1% për anë; funding REST historik
(kohë dhe mark price) pas daljes. Në rast mungese të të dhënave nuk
sajohet rezultat dhe pas 24 orësh mund të përjashtohet si DATA_GAP.
Funding në kufirin e kohës së daljes intra-minute është përafrim.
100 USDT notional virtual për rast, x1; pa kufizime të portofolit,
madhësi minimale të kontratës ose simulim order book/fill. Rastet mund
të mbivendosen. Shuma e PNL nuk është kthim i një portofoli të përbashkët.
Këto rezultate nuk autorizojnë tregtim dhe nuk garantojnë fitim.

### Ruajtja dhe shfrytëzimi

Skedar i veçantë research.json (atomik) dhe research-YYYY-MM-DD.ndjson
(shtohen matjet, max 6 MiB/ditë). Mbajtje deri 14 ditë të mëparshme
plus ditën aktuale për arkivin ditor, deri 2000 sinjale/14 ditë dhe 100
tituj/14 ditë për raportin. Pas rinisjes vazhdon vetëm nëse ishte ON;
mbledhja mbetet OFF nëse burimet e jashtme janë të çaktivizuara.
Nëse ka gabim leximi të skedarit, nuk mbishkruhet. Mos fshi Volume.
Kur ndalet, ndalen edhe vlerësimet; boshllëqet nuk plotësohen artificialisht.
Arkivi ditor dhe raporti JSON shkarkohen vetëm pas hyrjes OWNER.
Kërkesat shtesë REST: rreth 10/min + vlerësim, 1 WebSocket publik,
2 simbole të fiksuara. Kosto burimesh Railway mund të ketë; nuk krijohet
asnjë abonim apo API me pagesë. Nuk u testua në Railway të përdoruesit.


## v0.8 — Instalimi në telefon dhe njoftimet Web Push

**Ky version është përgatitur veçmas. Mos e publiko ndërkohë që mbledhja v0.7 duhet të vazhdojë pa ndërprerje.** Ndiq UPDATE.txt vetëm pas përfundimit të mbledhjes dhe backup-it. Motori `engines/research.js` dhe kodi i backtest-it janë të pandryshuar. Një redeploy normal i Railway mund ta ndalë përkohësisht procesin; arkivi dhe gjendja e mbledhjes varen nga Volume persistent me të njëjtin DATA_DIR.

- PWA mbi HTTPS: manifest, ikona 192/512, ikonë maskable dhe service worker. Hapet nga ekrani kryesor si aplikacion i pavarur; në Android rekomandohet Chrome. Kur butoni i instalimit nuk hap dialogun e sistemit, përdor menunë e Chrome. Nuk është APK, nuk është publikuar në Play Store.
- Nuk ruan në cache çmime, llogari, sinjale, HTML privat ose API. Pa internet nuk shfaq të dhëna të vjetra si LIVE.
- Njoftimet aktivizohen veçmas në çdo pajisje vetëm pas hyrjes dhe lejes së përdoruesit. OWNER, BASIC, FREE, PRO dhe ELITE marrin vetëm sinjalet që lejon paketa; lajmet e reja makro (Federal Reserve dhe BLS CPI/punësim, kur burimet i ofrojnë) janë për OWNER/PRO/ELITE. Sinjalet FREE kanë vonesë 15 minuta. Nuk dërgohen WAIT ose sinjale të vjetra para aktivizimit. Nuk është strategji e re dhe nuk parashikon saktësi apo fitim.
- Njoftimet grupohen (maksimumi 5 sinjale në një dërgesë, interval minimal 2 minuta për pajisje); jo premtim për një njoftim për çdo sinjal. Ruhet deduplikimi në disk; dërgesat që dështojnë nuk riprovohen automatikisht. Ofrohet Dërgo provë, çaktivizim dhe status i pranimit nga shërbimi.
- Përdoren çelësa standardë VAPID të gjeneruar një herë në server (paketa npm web-push), pa abonim të ri API. Railway mund të ketë kosto përdorimi. DATA_DIR/push.json përmban çelës privat dhe regjistrime pajisjesh: ruaje privatisht në Volume, mos e publiko. Kufiri: 3 pajisje/llogari, 100 gjithsej; riregjistrim pas 90 ditësh. Pas daljes nga llogaria ose bllokimit të abonentit, regjistrimi i përkatësisë hiqet; njoftime të pranuara më herët mund të jenë ende në radhë. Sistemi operativ mund të vonojë ose bllokojë dërgesat kur është offline, në kursim baterie ose pas force-stop.
- Asnjë API privat Binance, bilanc apo urdhër nuk dërgohet në push. Disa njoftime mund të duken në ekranin e kyçur; çaktivizo shfaqjen aty nëse dëshiron privatësi. Shërbimi dërgues nuk mund të konfirmojë se njoftimi u shfaq në telefon.
- Moduli push është i izoluar nga mbledhja; gabimet e konfigurimit/ruajtjes nuk e ndalin motorin LIVE. Testet lokale përdorin regjistrime sintetike dhe dërgues të simuluar. Instalimi real Android dhe mbërritja e njoftimit duhet të provohen pas deploy-it, me lejen e pajisjes.
- Statusi i tregtimit real mbetet `execution:false`. Asnjë funksion i ri i tregtimit.


## v0.9 — Grafikët, statistikat dhe kalendari

**Përditësim kumulativ:** përfshin v0.8 (PWA dhe Web Push) dhe të gjitha funksionet e v0.7. Mos publiko këtë ZIP derisa të mbyllet periudha e mbledhjes dhe të kontrollohet backup-i. Motorët market.js, analysis.js, risk.js, backtest.js, research.js, news.js dhe push.js nuk janë modifikuar. Arkivat e v0.7 lexohen në të njëjtën strukturë. Testi i integrimit verifikon që skedarët ekzistues research.json dhe NDJSON nuk mbishkruhen nga pamjet e reja. Një redeploy në Railway nuk garantohet pa ndërprerje; ruaj të njëjtin Volume dhe DATA_DIR.

### Grafikët & analiza (OWNER)
- BTCUSDT dhe ETHUSDT, intervalet 5m, 15m, 1h dhe 4h; deri 220 qirinj të mbyllur nga endpoint-i publik Binance USD-M Futures: https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Kline-Candlestick-Data . Refuzohen boshllëqet, duplikimet dhe të dhënat tepër të vjetra. Qiriu aktual i hapur nuk përdoret. Grafikët e qirinjve/volumit vizatohen lokalisht me Canvas; zoom 40–200, lëvizje në historik me shirit dhe zgjedhje e qiriut me prekje/maus/shigjeta.
- Nivelet Entry, SL, TP1–TP3 paraqiten vetëm për sinjal aktual e të vlefshëm (≤3 minuta); në grafik vetëm në shkallën e arsyeshme të çmimit. Grafiku shfaq kohën e mbylljes së qiriut dhe të përditësimit, jo tregtim ose tick në kohë reale.
- Trendi: ADX Wilder 14 (prag 25 për trend, nën 20 për range), EMA21/50 dhe çmim; volatiliteti nga raporti ATR i fundit me periudhën e mëparshme (≥1.5 i lartë, ≤0.7 i ulët). RSI, VWAP, pattern, BOS, sweep, FVG si heuristika. Zona të mundshme likuiditeti: grupe pivotesh të konfirmuara me dy qirinj në secilën anë, ≥2 prekje, tolerancë max(0.25 ATR, 0.01% çmimi), në 80 qirinjtë e fundit. Jo likuiditet real apo heatmap.
- Matje të laboratorit: CVD 60m, taker buy, imbalance/spread, OI, ndryshim OI, funding dhe korrelacion BTC/ETH. Nëse mbledhja është OFF, matja është e vjetruar (>150 sekonda) ose një burim mungon, shfaqet gjendja e mungesës. Zero nuk zëvendëson mungesën.
- Filtër kërkimor i veçantë, jo ndryshim i skanerit apo filtrim i abonentëve: score ≥65 në drejtim, trend i intervalit të zgjedhur, strukturë pa kundërshtim, CVD dhe imbalance në drejtim (≥0.10), spread ≤0.20%, OI/ndryshim i verifikuar, funding jo ekstrem në drejtim (≤0.05%) dhe volatilitet jo i lartë. Pragu i funding është eksperimental; nuk është statistikisht i kalibruar. Nëse mungon një kontroll, etiketohet pamjaftueshmëri. Nëse të gjitha kalojnë, përputhja nuk është dëshmi e fitimit. Nuk dërgon urdhra.
- Vetëm pronari i përdor pamjet e reja. Kërkesa shtesë publike vetëm kur hapet grafiku, një cache 60s për çift/interval, vetëm një kërkesë grafiku njëherësh dhe minimum 5s mes nisjeve. Nuk pritet nga cikli i mbledhjes.

### Statistikat & kalendari (OWNER)
- Raport 14-ditor nga vlerësimet ekzistuese: vetëm CLOSED me PNL neto të verifikuar, fitore/humbje, barazim, PF, PNL mesatar; veçmas BTC/ETH dhe LONG/SHORT. Kur nuk ka humbje pozitive të agreguara si emërues (p.sh. asnjë rezultat negativ), PF shfaqet i papërcaktuar. Kur ka më pak se 50 rezultate të mbyllura, paralajmërohet mostër e pamjaftueshme. Kjo nuk do të thotë se ≥50 provon avantazh. Grafiku PNL kumulativ rendit rastet sipas mbylljes; nuk përfaqëson equity të një portofoli, dhe nuk aplikohet përfitimi i përbërë.
- BLS kalendari zyrtar iCal: https://www.bls.gov/help/hlpiCAL.htm / https://www.bls.gov/schedule/news_release/bls.ics , CPI, Employment Situation, PPI dhe JOLTS. Ngarkim me kufi 1MB, timeout dhe cache deri 6h; zonat kohore të deklaruara Eastern/UTC konvertohen duke verifikuar DST. Orë e panjohur, iCal i pakuptueshëm ose feed i padisponueshëm → nuk jepen kujtesa të sajuara. Nuk trajtohen rregulla përsëritjeje të iCal.
- FOMC: data orientuese nga orari i rishikuar i publikuar 12 nëntor 2026, https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm dhe https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm . Të datuara deri janar 2028, jo oraret e verifikuara drejtpërdrejt; nuk ka njoftime të automatizuara për FOMC në këtë version. Takimi tetor 2027 është diskutim strategjie sipas publikimit, jo vendim i planifikuar.
- Paralajmërime brenda faqes 60 min përpara ngjarjeve BLS nga feed i vlefshëm; për OWNER me njoftime lajmesh të aktivizuara, kujtesë push deri 30 min përpara, nëpërmjet radhës ekzistuese (jo garanci kohe/dërgese, mund të humbet nëse pajisja/serveri nuk është aktiv). Teksti përmban kohën e planifikuar UTC. Lajmet push të v0.8 për abonentët mbeten sipas paketës. Kujtesat e kalendarit mund të çojnë te faqja Lajmet; kalendari ndodhet te Statistikat & kalendari.
- Modulet e reja dhe gabimet e feed-it janë të izoluara, nuk shkruajnë mbi arkivin e mbledhjes. Testet lokale përdorin fixture të simuluara, jo Binance/BLS në prodhim. Instalimi në Android, dërgimi real push, formati aktual i feed-it BLS dhe pamja në pajisje verifikohen pas deploy-it të miratuar. Nuk është rekomandim financiar apo sistem i gatshëm për tregtim.

## v0.10 — Replay i sinjaleve të Laboratorit LIVE (OWNER)
**Version kumulativ, përfshin v0.8/v0.9. MOS bëj deploy gjatë mbledhjes së planifikuar.**
Replay nuk ndryshon skanerin, publikimin e sinjaleve, konfigurimin e rrezikut, laboratorin ose abonentët. Nuk ka urdhra realë, tregtim automatik ose strategji të aktivizuar. Nis vetëm nga pronari; mund të anulohet pa ndalur mbledhjen. Motorët ekzistues të tregut, analizës dhe laboratorit mbeten të pandryshuar.
- Përdor arkivin e sinjaleve BTCUSDT/ETHUSDT të disponueshëm në server. Zgjidh 1/3/7/14 ditë dhe maksimum 30/60/120 raste më të fundit, me 60 minuta historik të plotë pas hyrjes. Sinjalet e papjekura, formatet e pavlefshme, duplikimet dhe kufiri i përzgjedhjes shfaqen veçmas. Secila variant dhe skenar kostosh përdor të njëjtën listë rastesh. Asnjë rezultat nuk supozohet kur mungojnë qirinj ose funding i nevojshëm.
- Krahasohen: origjinali v0.7; filtri i hyrjes; konfirmimet; SL/TP dinamik ATR; pa mbivendosje; dalja nga kthimi i trendit; kombinimi. Hyrja bazë është hapja e minutës pas regjistrimit. Filtri i hyrjes kontrollon distancën e referencës nga EMA9 (≤1.25 ATR në drejtim), moshën (≤60s), distancën nga qiriu i fundit 1m (≤0.75 ATR), amplitudën e qiriut 5m (≤2.5 ATR) dhe hapësirën deri te TP (≥2 herë kostoja e përafërt e vajtje-ardhjes). Refuzimi virtual i një gap-i të pafavorshëm (>0.5 ATR me slippage) nuk përfaqëson një lloj urdhri të implementuar në bursë.
- Konfirmimet: score i nënshkruar ≥65 në drejtim; EMA9/21 në 5m dhe 15m, ADX ≥25 për trend; CVD dhe imbalance në drejtim (≥0.10 imbalance), spread ≤0.20%, OI dhe ndryshim OI të disponueshëm e të freskët, funding në drejtim ≤0.05%, volatilitet jo i lartë. OI është kontroll mbulimi, jo provë drejtimi. Të dhënat e arkivuara të flow/book/OI duhet të paraprijnë sinjalin, jo të përdoren nga e ardhmja. Për sinjale pa kontekst të ruajtur, varianti mund të bllokohet. Këto matje nuk janë prova statistikisht të pavarura.
- Regjimi i tregut: UP/DOWN, RANGE (ADX <20), MIXED ose UNKNOWN. Volatiliteti nga ATR 5m ndaj true range paraprak (≥1.5 HIGH, ≤0.7 LOW). Llogaritja fillon me të paktën 24 qirinj 15m të mbyllur; nuk përdor qirinj pas sinjalit për hyrjen. SL dinamik fillon në 1.5 ATR dhe TP në 3 ATR; pas një lëvizjeje të favorshme ≥1R në mbyllje 5m, provon break-even me kostot e vlerësuara (pa funding) dhe trailing 1.5 ATR. Stop-i shtrëngohet vetëm për minutën pasuese, nuk zgjerohet dhe nuk garanton humbje zero. Kthimi: dy mbyllje 5m me drejtim të kundërt, dalje në hapjen pasuese; gap i stop-it ka përparësi. Në një minutë me prekje të SL dhe TP, SL ka përparësi.
- Pa mbivendosje: një rast i hapur për çift, minimumi 15 minuta mes hyrjeve të pranuara; në mungesë të një rezultati të verifikuar, dritarja bllokohet konservativisht 60 minuta. Simulime të veçanta BTC/ETH, jo portofol me marzh të përbashkët.
- Nominal virtual 100 USDT, x1, komision 0.05% për anë. Slippage 0.05/0.10/0.20% për anë. Vlerësim i funding historik, jo vlera të sajuara. PNL, PF (i papërcaktuar pa humbje), fitore, kosto, arsyet e filtrimit, regjimet, 70/30 kronologjik, MFE/MAE. MFE/MAE janë kufij të poshtëm të lëvizjeve të vlerësuara nga minutat e qëndrimit të plotë dhe çmimi i daljes; nuk përcaktojnë rendin brenda minutës së daljes. Ndarja 70/30 është diagnostike, jo provë e pavarur kur arkivi është parë më herët. Paralajmërim nën 50 mbyllje gjithsej ose nën 20 në fund. Krahasimi me PNL origjinal të arkivuar shfaq numrin e rasteve të krahasuara dhe devijimet >0.01 USDT.
- Kërkesa publike Binance të kufizuara, njëra pas tjetrës, deri 500 qirinj 1m për rast dhe një kërkesë funding për çift. Replay dhe backtest-i historik nuk nisen njëkohësisht; ndalohet testi kur vërehet rate limit. Nuk mund të garantohet se ngarkesa e përbashkët API/CPU në Railway nuk vonon mbledhjen; fillo me 30 raste, kontrollo ciklet dhe anulo vetëm Replay nëse ka vonesa.
- Raporti mbetet në memorie deri te testi tjetër ose restart-i; shkarko JSON kur përfundon. Nuk modifikon arkivin. Restarti nuk është migrim i garantuar pa ndërprerje. Parametrat janë hipoteza të fiksuara, jo të optimizuara ose të provuara në treg. Nuk përfshin fill real, book historik të plotë, likuidime, mark-price trigger, filtra kontrate, leverage real apo kufij të garantuar humbjeje. Testet lokale përdorin fixtures; performanca në arkivin aktual, funksionimi në Railway dhe në telefon duhen verifikuar pas backup-it dhe miratimit të deploy-it.

## v0.11 — Pullback, mbyllje e pjesshme, mbrojtje dhe regjistrim paralel LIVE

**Version kumulativ i v0.10.** Mbledhja e mëparshme nuk ndryshohet. Motorët research.js, market.js, risk.js, analysis.js, news.js, backtest.js, push.js, insights.js dhe calendar.js mbeten byte për byte të njëjtë. Ky paketim është përgatitur lokalisht; nuk është vendosur në Railway. Për deploy më vonë ndiq UPDATE.txt.

### Replay V11: 12 variante, 3 skenarë kostosh
Shtatë variantet e v0.10 mbeten për krahasim, me të njëjtat parametra. Pesë variante të reja janë hipoteza fikse (jo të optimizuara ndaj 8 rezultateve të njohura):
1. **Pullback**: drejtimi kërkon regjimin UP/DOWN të llogaritur para sinjalit. Prit maksimumi 15 minuta pas hyrjes origjinale; EMA9 dhe ATR5m ngrijnë në kohën e sinjalit, zona EMA ±0.25 ATR. Pas prekjes, kërko mbyllje 1m në drejtim, në anën e duhur të EMA, jo më larg se 0.75 ATR, mbi/nën mbylljen e mëparshme sipas drejtimit dhe qiri me trup në drejtim. Hyrja virtuale vetëm në hapjen pas konfirmimit; gap i pafavorshëm >0.5 ATR nga mbyllja e konfirmimit bllokon hyrjen. Prekja e SL/TP gjatë pritjes anulon rastin. Hyrja duhet të jetë ende mes SL/TP origjinale. Maksimumi total 60 minuta nga hyrja origjinale, jo 60 minuta shtesë.
2. **Dalje 50%**: në gjysmën e distancës së çmimit nga hyrja e simuluar në TP2 origjinal, mbyll virtualisht gjysmën e sasisë; pjesa tjetër në TP2, SL ose TIME. Komisioni i hyrjes ndahet proporcionalisht; çdo leg ka komision daljeje dhe slippage, funding sipas sasisë ende të hapur deri në kohën e daljes së secilit leg. Pa filtra realë minQty/stepSize për ndarjen. Kur SL dhe çfarëdo target-i preken në të njëjtin qiri, SL ka përparësi; gap i pafavorshëm në SL llogaritet me hapjen. Rendimentet e tregut brenda minutës nuk njihen.
3. **Mbrojtje fitimi**: ndjek kulmin e mbylljeve të qirinjve të mbajtur, jo çmimin maksimal të qiriut. Kur kulmi favorizues arrin max(0.75R, 2× distanca break-even me komision/slippage), propozon ruajtje të 25% të lëvizjes së kulmit ose break-even pas kostove (cilido më mbrojtës); jo nëse propozimi gjendet përtej mbylljes apo target-it. Stop-i shtrëngohet vetëm për minutën e ardhshme dhe nuk zgjerohet. Funding/gap mund ta bëjnë një dalje negative edhe me stop të shtrënguar. Nuk është urdhër në Binance.
4. **Filtër kostosh**: në çmimin e simuluar të hapjes, rishikon target/stop pas komisioneve dhe slippage. Kërkon fitim të skenarit në target ≥ kostos së përafërt të vajtje-ardhjes dhe raport neto reward/risk ≥1.5, me humbje pozitive të vlerësuar në stop. Në kombinim me daljen e pjesshme, llogarit përfitimin e dy target-eve sipas gjysmave, jo të gjithë sasinë në TP2. Është projektim i target-it, jo fitim i pritur statistikor. Funding i ardhshëm dhe spread i veçantë nuk parashikohen; slippage është skenar kostoje ekzekutimi, jo matje e spread-it real. Ndryshimi i skenarit mund të ndryshojë edhe rastet e pranuara.
5. **Kombinuar**: 4 elementet e reja së bashku. Nuk pretendon pavarësi mes filtrave.

Të gjitha variantet mbeten virtuale 100 USDT nominal, x1, komision 0.05% dhe slippage 0.05/0.10/0.20% për anë. Raport JSON përfshin pritjen e hyrjes, hollësitë e leg-eve, çmimet e stop/target, koston e projektuar dhe PNL pas funding të verifikuar. MFE/MAE janë kufij të poshtëm, jo rendi i lëvizjeve brenda minutës. Për krahasim të drejtë nuk ndryshohen sinjalet e skanerit ose rezultatet e arkivuara. Një variant pa hyrje ka PNL të papërcaktuar (—), jo 0 ose fitore. Parametrat nuk janë rekomandime tregtimi apo strategji të validuara.

### Strategjitë LIVE V11 (OWNER)
- Regjistër prospektiv i sinjaleve të reja që skaneri tashmë regjistron në Laboratorin LIVE (BTC/ETH). Nuk është skaner i ri i çdo çifti dhe nuk ka urdhra/testnet. Përgatitja e rezultateve bëhet pas maturimit të dritares +62 minuta me qirinj historikë, jo ekzekutim i simuluar tick pas tick.
- Përdor 7 variante të pavarura: bazë v0.7, V10 hyrje me filtër dhe 5 V11. Çdo rast regjistrohet me kohën e regjistrimit; vetëm rastet e regjistruara **para** minutës së hyrjes e të përfunduara futen në tabelën prospektive. Garantohet vetëm regjistrim para hyrjes për ato raste, jo performancë e pavarur statistikisht. Rastet e regjistruara vonë (p.sh. pas restartit) mbahen veçmas, jo në agregatin prospektiv. Nuk aplikohet kufizim portofoli i përbashkët ose dedup mes rasteve; çdo rast është simulim i veçantë.
- OFF si parazgjedhje; aktivizim nga pronari kur Laboratori LIVE është ON. Ndalimi vetëm i testit V11 nuk ndal mbledhjen origjinale; pas rifillimit pranohen sinjalet që nga aktivizimi i ri, ndërsa rastet e mëparshme të regjistruara ruhen. Gjendja ruhet atomikisht në DATA_DIR/lab11.json, maksimumi 300 raste, 14 ditë, eksport JSON i plotë. Arkivi i korruptuar nuk mbishkruhet. Mos publiko lab11.json në GitHub.
- Timer i pavarur 10s për regjistrim, maksimum një vlerësim në minutë dhe vetëm kur Laboratori LIVE është ON dhe nuk ka Replay/backtest në proces. Në anën tjetër, replay/backtest nuk nisin kur një vlerësim V11 është duke punuar. Kërkesat e vlerësimit përdorin vetëm endpoint-e publike të kufizuara. Për rate limit ose historik të munguar: prit 5 min, deri 3 tentativa; pastaj DATA_GAP, jo PNL i shpikur. Të dhënat e arkivit origjinal nuk ndryshohen. Kjo ul përplasjet, por nuk garanton zero vonesë të API/CPU ose zero boshllëk për shkak të Railway.
- Nuk ka njoftime të reja automatike të varianteve apo publikim për abonentët. Njoftimet e v0.8/9 mbeten siç ishin. Mostra 50 mbyllje për variant është vetëm referencë orientuese, jo provë e fitimit.

### Përgatitje Binance (OWNER) — DRAFT ONLY
- Panel i ri për projekt-urdhër manual; përdor kontrollet e mëparshme vetëm GET ndaj Binance: llogari, marzh i disponueshëm, risk ditor i vlerësuar, filtrat e sasisë dhe çmimit, komision, leverage bracket dhe urdhra/pozicione të hapura. Nëse kontrollet mungojnë, dështojnë ose janë të vjetruara, projekt-urdhri bllokohet. Nuk shton sasinë për të kaluar minimumin; ruan zgjedhjet x1/x2/x3/x5/x10 të konfigurimit. Leverage është vetëm i kërkuar, jo i vendosur në Binance.
- Projekt-urdhri i panënshkruar paraqet drejtimin MARKET të synuar, sasinë e vlerësuar, SL/TP të planifikuara, identifikues dhe skadencë 30s (jo token autorizimi për tregtim). Nuk jep urdhra të ekzekutueshëm dhe nuk krijon urdhra mbrojtës. Në realizimin e ardhshëm, urdhrat mbrojtës duhet të varen nga sasia realisht e mbushur, mënyra e pozicionit dhe nga konfirmimi i bursës. Referenca teknike për integrimin e ardhshëm: https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/trade .
- **Nuk ka transport për dërgim urdhrash realë në v0.11.** Manual/automatik gjithmonë OFF; asnjë variable apo klikim nuk e aktivizon. Auto-preview i v0.2/v0.7 mbetet vetëm kontroll. Nuk është implementuar ende ekzekutimi i pozicioneve, vendosja reale e SL/TP, mbyllja emergjente në bursë, kontrolli i mbushjeve, stream-i privat, rikuperimi/idempotenca reale, ose kufiri real i humbjes. Këto janë hapa të ardhshëm dhe kërkojnë verifikim të veçantë të autorizimit dhe sigurisë. Mos jep leje tërheqjeje ose çelësa në chat.
- Testet lokale mbulojnë llogaritjen e varianteve me fixtures, kohën e hyrjes/stop-it, funding e daljeve të pjesshme, autentikim/CSRF, regjistrimin dhe restartin, bllokimin e shkëmbimit të urdhrave, ruajtjen e arkivit të vjetër dhe ndërfaqen e simuluar. Nuk janë testim real i bursës apo telefonit. Kërkohet verifikim i rezultateve të tua pas upgrade-it; nuk garantohet fitim.

## v0.12.0 — Portofoli virtual dhe cilësia e arkivit

- Të gjitha funksionet e v0.11 mbeten. Laboratori kryesor, replay, V11,
  order flow dhe njoftimet kanë implementimin e mëparshëm. Nuk ka mekanizëm
  urdhrash realë ose demo të Binance. Draft-i i urdhrave mbetet vetëm lexim.
- **Portofoli V12** është opt-in për OWNER. Aktivizo së pari Laboratorin LIVE
  dhe Strategjitë LIVE V11. Nisja e V12 nuk ndal asnjërin.
  Kapitali dhe konfigurimi virtual fiksohen në nisjen e parë. Default:
  1000 USDT virtual, 100 USDT notional, x1, risk i projektuar 1%,
  kufi ditor i humbjes 2% (të konfigurueshëm në nisje, jo rekomandim financiar).
- Shtatë variante (origjinali, V10 timing, pesë V11) me tri kosto secili
  kanë 21 bilance të veçanta, jo një portofol të bashkuar. V12 përdor
  rezultatet e V11; nuk bën kërkesa të reja në Binance. Rasti duhet të
  jetë regjistruar nga V11 dhe V12 para minutës së planifikuar të hyrjes,
  përndryshe shënohet VONË, pa PNL. Për secilin portofol, një rast i
  pranuar rezervon slotin BTC/ETH derisa të kalojë horizonti 60 minuta
  dhe të merret rezultati nga V11. Kjo vlen edhe kur varianti nuk hyn.
  Kandidatët gjatë rezervimit bllokohen; asnjë rihapje retrospektive.
  PNL kreditohet në kohën e marrjes së rezultatit, jo kur supozohet
  se është mbyllur pozicioni. Nuk simulohet fill aktual apo pozicion
  i hapur në kohë reale. Kapitali i lirë kontrollohet me notional x1.
- PNL i V11 (nominal 100 USDT) shkallëzohet proporcionalisht me nominalin
  virtual të zgjedhur. Nuk simulohet madhësia minimale, rounding, depth,
  kontratat, likuidimi, ose marzhi real. Risku paraprak përdor referencën
  e sinjalit, SL, komision dhe slippage stres 0.2% për anë; nuk garanton
  kufirin e humbjes nga gap apo funding. Humbja ditore e realizuar në
  marrjen e rezultateve krahasohet me bilancin në fillim të ditës UTC;
  pasi kalohet kufiri, ndalen rezervimet e reja deri në ditën tjetër.
  Nuk është stop i garantuar për një pozicion real.
- Drawdown llogaritet vetëm nga pikat e bilancit të realizuar.
  Një rezultat i munguar në rast të rezervuar bllokon portofolin
  përkatës; nuk supozohet humbje zero dhe nuk rikrijohet rezultati.
  Eksporti JSON ruan rastet, arsyet e filtrimit, bilancet, kurbën dhe
  parametrat. Kufiri 1000 raste, pa fshirje automatike. Nuk ka reset
  për të mbrojtur provën nga përzgjedhja e rezultateve; arkivo raportin.
  Ndalimi ndalon vetëm regjistrimin e ri, ndërsa rastet e mëparshme
  mund të marrin rezultat nëse V11 vazhdon. Pas heqjes së rezultateve
  të V11 nga dritarja 14-ditore, raste pa rezultat shënohen DATA_GAP.
  Mungesa e të dhënave e bën rezultatin e portofolit të paplotë.
- `portfolio12.json` ruhet veçmas dhe atomikisht në DATA_DIR. Nuk
  modifikohen `research.json`, `lab11.json`, arkivat NDJSON,
  identitetet push apo parametrat e tregtimit. Restart mund të humbasë
  mundësi regjistrimi para hyrjes; dëshmohet koha reale e regjistrimit.
- **Cilësia e të dhënave**: diagnostikë read-only e dy datave UTC
  që mbulojnë 24 orët e fundit; numëron matje unike për çift, dublikate
  të timestamp-it, matje me book/OI/funding/flow të pranishme ose të
  pjesshme, rreshta jo të vlefshëm dhe intervale >150 sekonda mes
  matjeve. Nuk supozon sa minuta/sinjale humbën; matjet para të parës
  dhe pas të fundit nuk llogariten si boshllëqe. Shfaq moshën e mostrës
  së fundit dhe statusin e skedarëve. Lexim me kufi 6 MiB për skedar dhe
  cache 60s, pa shkrime ose kërkesa në Binance.
- Testet lokale ushtrojnë rrezikun virtual, rendin kohor, rezervimet,
  kreditimin e vonuar, humbjen ditore UTC, hendekun e të dhënave,
  persistencën dhe autorizimet. Nuk testojnë përfitimin në treg real.

## v0.13.0 — Binance Futures Demo V13 (OWNER)

Zgjerim i v0.12.0, jo zëvendësim i Laboratorit LIVE. Ky modul është
eksperiment për integrimin me API-në **Demo**; nuk është provë e
fitimprurësisë së strategjive. Ekzekutimi real mbetet OFF. Nuk ndryshon
motorët e v0.12, skedarët e tyre, njoftimet apo konfigurimin e volume.

### Aktivizimi me dy hapa

1. Ngarko versionin në branch të veçantë dhe verifiko sipas UPDATE.txt.
   Para merge ruaj eksportet dhe shëno matjet/statuset. Një deploy me
   volume mund të ndërpresë përkohësisht mbledhjen. Mos fshi /data.
2. Fillo me Demo OFF. Vetëm në llogarinë zyrtare Binance Demo Futures
   (jo llogari real), krijo një çift çelësash HMAC të dedikuar. Përdor
   llogari të dedikuar pa pozicione ose urdhra, One-way, Single-asset,
   leverage x1 (BTCUSDT/ETHUSDT). Mos i jep çelësit leje të panevojshme.
   Mbaji çelësat në Railway Variables, jo në GitHub, chat ose shfletues:
   DEMO_API_KEY dhe DEMO_API_SECRET. Mos ndrysho BINANCE_API_KEY/SECRET.
   DEMO_TRADING_ENABLED=false (parazgjedhja).
3. Pas deploy kontrollo /health, Laboratori LIVE, V11 dhe Portofoli V12.
   Hap Binance Demo V13. Kontrollo llogarinë, bilancin dhe statusin.
   Plotëso çiftin, anën, nominalin virtual, SL dhe TP të vlefshme për
   çmimin DEMO; shtyp Testo në Binance Demo (pa pozicion). Test endpoint
   nuk ekzekuton urdhër; nuk është provë e mbushjes/SL/TP.
4. Vetëm pas këtij testi të verifikuar, nëse pronari vendos ta provojë
   një mbushje Demo, vendos DEMO_TRADING_ENABLED=true. Ky ndryshim mund
   të nisë redeploy; përsërit kontrollin dhe testin. Armatos manual dhe
   konfirmo Dërgo urdhër manual DEMO. Verifiko në Binance Demo direkt:
   pozicionin, SL/TP dhe mbylljen. Vetëm më pas provo AUTO. Asnjë mënyrë
   nuk përdor para reale, as nuk aktivizohet vetë pas restart-it.

### Rregullat e eksperimentit

- Host i fiksuar https://demo-fapi.binance.com; endpoint-et e lejuara
  janë të listuara në engines/demo13.js. Pa fallback real; çelësat realë
  nuk përdoren. Kërkesat nuk ndjekin redirect dhe nuk ripërsërisin POST
  të paqartë. Log-u dhe raporti nuk përmbajnë çelësat.
- Nominal i kërkuar 10–250 USDT Demo; nuk rritet për të plotësuar
  minimumin. x1; IOC me limit të kufizuar (0.15% nga kuota përkatëse),
  mund të mbushet pjesërisht ose aspak. Çdo hyrje kontrollohet përsëri
  me të dhënat Demo, kontratën aktuale, bilancin, çmimet dhe historinë
  e realizuar të ditës UTC. Marrëveshje me një tentativë, 15 minuta nga
  armatosja, maksimumi 3 tentativa UTC/ditë, një pozicion i gjurmuar.
- Kufij paraprakë të zgjedhur për v0.13: humbja e modeluar për rast
  maksimumi 2 USDT, 1% e wallet Demo ose buxheti ditor i mbetur (më
  i vogli); buxheti ditor min(10 USDT, 2% e wallet minus PNL ditore).
  Përllogaritja ditore është përafrim nga realized PNL, komisionet dhe
  funding në USDT; nuk korrigjon transferet dhe nuk është limit i
  garantuar. Modeli i kostos .4% nuk është tarifë faktike. Risku dhe
  shpërblimi neto i vlerësuar duhet të përputhen me filtrin e kodit.
- AUTO: vetëm sinjal i ri BTC/ETH nga skaneri kryesor me |score| >=70,
  i regjistruar pas armatosjes, i freskët dhe me çmim Demo brenda .3%
  të referencës LIVE. Nuk zgjedh variante V11/V12, nuk mëson/optimizon
  parametrat. Armatosja konsumohet edhe nëse preflight bllokon hyrjen.
- Pas hyrjes, verifikohet statusi terminal dhe sasia; pastaj përpiqet të
  vendosë STOP_MARKET dhe TAKE_PROFIT_MARKET conditional closePosition
  me MARK_PRICE. SL/TP janë kërkesa të veçanta, jo një urdhër atomik.
  Nëse mungon mbrojtja, provohet një mbyllje reduceOnly vetëm kur
  ekspozimi përputhet me rastin e gjurmuar. Kur nuk mund të verifikohet
  gjendja, ATTENTION bllokon hyrjet e tjera; kontrollo direkt Demo.
  Nuk garantohet mbyllja në rast gap, rrjet të dështuar ose restart.
  Kontroll periodik dhe tentativë mbylljeje pas 60 minutash për rastin
  PROTECTED. Ndalimi i hyrjeve nuk anulon një kërkesë tashmë dërguar e
  nuk mbyll pozicionin. Mos tregto paralelisht në llogarinë e dedikuar.
- Arkivi demo13.json është i veçantë në DATA_DIR; nuk ndryshon
  research.json, arkivat NDJSON ose portofolin. Mos e fshi për të
  zhbllokuar një rast të paqartë. Mos ndrysho çelësat nëse ka rast aktiv.
  Arkivi i korruptuar ose i lidhur me çelës tjetër bllokon modulin.
  Nëse ndryshon llogaria Demo pas përfundimit, ruaj arkivin e vjetër
  dhe kërko procedurë migrimi. Mos kopjo të dhëna private në GitHub.
- Një instancë serveri me volume; nuk ka koordinim të shumë replikave.
  V0.13 është testuar lokalisht me API të simuluar dhe testet e
  regresionit. Nuk është testuar kundrejt llogarisë aktuale Demo,
  nuk konfirmon leje/fill të saktë apo disponueshmëri rajonale.

Dokumentacioni i Binance (kontrolluar gjatë zhvillimit):
https://developers.binance.com/docs/derivatives/usds-margined-futures/general-info
https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Order
https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Algo-Order
https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Order-Test

## V0.14.0 — diagnostikë dhe rikuperim Binance Demo

V0.14 ruan funksionet V0.13 dhe nuk ndryshon Laboratorin LIVE, V11, V12
ose strategjitë. Nuk ndryshon DATA_DIR dhe nuk migron arkivin demo13.json.
Nuk ka endpoint të ekzekutimit me para reale.

- Zgjidh BTCUSDT ose ETHUSDT dhe nominalin virtual, pastaj shtyp
  **Diagnostiko çiftin (vetëm lexim)**. Nuk kërkon SL/TP, nuk ndryshon
  leverage dhe nuk dërgon test urdhri apo urdhër. Tregon kuotën e marrë
  nga Demo, leverage të raportuar nga Binance, konfigurimin, gjendjen
  e pozicioneve/urdhrave, kufijtë e kontratës dhe bilancin.
- Jep PNL të realizuar, komision, funding, PNL neto të ditës UTC,
  kufirin dhe buxhetin e mbetur, si dhe orën e fillimit të ditës së re.
  Përdor të njëjtën formulë të V13; nuk heq ose rrit kufirin. Nëse
  historia është e paplotë, mungon, është në asete të tjera ose ka
  1000 regjistrime (mund të jetë e cunguar), kontrolli bllokohet.
  Ky vlerësim nuk është një kufi i garantuar dhe përdor vetëm historinë
  e ditës aktuale; dita e re nuk garanton që testi tjetër do të kalojë.
- Diagnostika nuk është provë e ekzekutimit. Plotëso SL/TP dhe bëj
  testin e posaçëm pa hapje pozicioni. Mesazhi i testit shfaqet edhe
  pranë formularit. V14 pranon vetëm leverage 1x të verifikuar dhe
  nuk ndryshon leverage automatikisht.
- Për armatosje kërkohet test i pranuar brenda 15 minutave, po atë
  ditë UTC, me të njëjtin çift dhe nominal. AUTO kufizohet në çiftin
  e testuar, jo të dy çiftet njëherësh. Hyrja ka përsëri preflight
  të plotë; nuk aktivizohet pas restart-it.
- Pas restart-it ose gjendjes së paqartë, kontrolli i parë i rastit
  ekzistues është vetëm për lexim. Mund të konfirmojë flat, të
  verifikojë mbrojtjet ose të bllokojë me ATTENTION. Nuk ripërsërit
  një mbyllje të paqartë automatikisht. Nëse Demo është OFF, nuk
  anulon urdhra as nuk mbyll pozicione. Gjendja flat dhe pa urdhra
  duhet verifikuar përpara pastrimit të rastit lokal. Mbrojtjet dhe
  mbylljet nuk garantohen; rastet e paqarta kontrollohen manualisht.
- Nuk duhen variabla, endpoint-e, çelësa apo volume të rinj. Mbaj
  DEMO_TRADING_ENABLED=false gjatë diagnostikës. Mos fshi arkivat.
  Një deploy me volume mund ta pauzojë përkohësisht mbledhjen;
  për vazhdimësi të plotë lëre versionin aktiv të punojë deri në
  momentin e planifikuar për përditësim.
- Testuar lokalisht me përgjigje të simuluara të Binance, jo me
  çelësat ose llogarinë e përdoruesit. Nuk është bërë deploy.

## V0.15.0 — historiku Demo dhe kontrolli LIVE

V15 ruan funksionet e V14 dhe arkivat ekzistuese. Nuk ndryshon
DATA_DIR, nuk ndal mbledhjen dhe nuk migron asnjë skedar të dhënash.
Asnjë endpoint i ri për dërgim urdhrash; ekzekutimi real mbetet OFF.

- **Binance Demo V15 → Historiku i llogarisë Demo**: zgjidh sot,
  3 ose 7 ditë kalendarike UTC (përfshirë ditën aktuale, e pjesshme).
  Kërkohet vetëm një GET në të njëjtin host DEMO të fiksuar,
  /fapi/v1/income, me startTime/endTime dhe limit 1000. Kontrolli
  është manual, me pauzë të paktën 15 sekonda ndërmjet kërkesave
  dhe nuk nis kur një rast i gjurmuar ose armatosje janë aktive.
  Nuk kërkon aktivizimin DEMO_TRADING_ENABLED. Vetëm pronari me
  sesion dhe CSRF mund ta kërkojë.
- Raporti ndan PNL të realizuar, komisione dhe funding në USDT
  nga flukset e tjera (p.sh. transfertat). Ka ndarje sipas ditës
  UTC, çiftit dhe llojit të fluksit/asetit. Asetet e tjera nuk
  konvertohen. Nuk është PNL totale e llogarisë nëse ka asete të
  tjera. Regjistrimet përfshijnë gjithë llogarinë Demo, jo vetëm
  veprimet e këtij moduli; numri i rreshtave nuk është numër
  tregtimesh. Asnjë ndryshim i formulës/kufijve të riskut V14.
- Nëse përgjigjja arrin 1000 regjistrime ose përmban format të
  pavlefshëm apo dublike të identifikuara, totalet nuk llogariten.
  Zgjidh periudhë më të shkurtër; mungesa e gabimeve në format
  nuk garanton plotësinë e historisë së bursës. Raporti ka
  regjistrimet e vlefshme pa identifikues transaksionesh/trade
  dhe pa çelësa. UI shfaq 50 të fundit; JSON përfshin deri në
  1000. Nuk ruhet raporti në server dhe nuk publikohet.
- **Cilësia e të dhënave**: kontroll shtesë për moshën e ciklit,
  burimeve BTC/ETH dhe matjeve në arkivin e 24 orëve të fundit.
  FRESH tregon matje të freskëta në çastin e kontrollit, jo provë
  e mbledhjes pa ndërprerje. LATE mbi 150 s; CHECK/UNKNOWN kur
  burimi nuk verifikohet; ERROR/OFF sipas gjendjes. Raporti
  përfshin dublike, boshllëqe, rreshta të pjesshëm, numrin e
  matjeve dhe madhësitë e arkivave të lexuara. Nuk ka kërkesa
  Binance nga ky kontroll. Ruaje JSON para/pas deploy për
  krahasim; ai nuk zëvendëson eksportet e arkivave origjinale.
- **/health** shton uiVersion, uiVersions dhe releaseMatch
  (kontroll i shenjave të versionit të HTML, demo13.js,
  portfolio12.js dhe package.json në nisje). Një mospërputhje
  regjistrohet në log, por nuk ndal serverin. Nuk është test i
  plotë i ndërfaqes. Kontrollo edhe menunë Binance Demo V15 dhe
  footer v0.15.0, plus matjet LIVE dhe V11/V12 pas deploy.
- Asnjë variabël e re; mos i vendos çelësat ose të dhënat private
  në GitHub. Mbaje Demo OFF gjatë këtij kontrolli. Deploy i një
  instance të vetme me volume mund të sjellë pauzë. Për të
  shmangur ndërprerjen e tanishme, mos e aktivizo versionin derisa
  të kesh vendosur kohën e përditësimit dhe eksportuar arkivat.
- Teste lokale me API të simuluar; nuk është verifikuar historiku
  i ri kundrejt llogarisë së përdoruesit ose serverit prod.

Referencë: Binance Futures REST, Get Income History (USER_DATA):
https://developers.binance.com/docs/derivatives/usds-margined-futures/account/rest-api/Get-Income-History


## V0.16.0 — laboratori i konfigurueshëm i strategjive

Ky version përfshin V15 dhe shton menunë OWNER **Strategjitë V16**.
Qëllimi është të testohen hipoteza të reja pa ndryshuar kodin ose bërë
deploy sa herë ndryshojnë parametrat. Asnjë ndryshim në sinjalet e
skanerit, mbledhjen LIVE, V11/V12, llogaritë, PWA apo kufijtë Demo.

- Ruaj deri 12 variante individuale, me emër dhe konfigurim të
  pandryshueshëm. Për rishikim, kopjo parametrat dhe krijo një variant
  të ri. Hiq një variant vetëm nga lista; raportet dhe eksperimentet
  mbajnë kopjen e konfigurimit origjinal. Zgjidh 1–6 variante njëherësh.
- Parametrat: BTC/ETH, LONG/SHORT, score në drejtim të sinjalit,
  regjimi, ADX, ATR 5m si përqindje, distanca në drejtim nga EMA9 (ATR),
  konfirmimet e arkivuara CVD dhe order book/spread, hyrje e menjëhershme
  ose pullback, SL/TP origjinal ose ATR nga referenca e sinjalit, dalje
  e pjesshme, mbrojtje dinamike dhe filtër kosto/RR i V11.
  Nuk është gjuhë programimi arbitrare ose AI vetë-optimizuese.
- **Replay V16**: 24 orë, 3/7/14 ditë, deri 30/60/120 sinjale
  të maturuara të arkivit BTC/ETH. E njëjta mostër dhe të njëjtat
  qirinj/funding për çdo variant dhe kontrollin v0.7. Ndarje kronologjike
  70/30, pa optimizim automatik. Parametrat mund të filtrojnë raste të
  ndryshme; PNL krahasohet me numrin e mbylljeve dhe rasteve të filtruara.
  Kosto fikse, nominal 100 USDT x1, komision 0.05% për anë,
  slippage 0.05/0.10/0.20%; 60 minuta nga hyrja e planifikuar.
  Ky nuk është portofol: rastet mund të mbivendosen. Nuk simulohet
  mbushja reale ose libri historik; konfirmimet e arkivuara kërkojnë
  timestamp të vlefshëm para sinjalit.
- **Studimi prospektiv**: nis manualisht me një grup të fiksuar.
  Regjistrohen sinjale të reja të arkivit BTC/ETH çdo 10 s; vetëm ato
  të regjistruara përpara minutës së hyrjes llogariten në rezultat.
  Sinjalet e regjistruara vonë mbahen veçmas. Vlerësimi përdor qirinj
  historikë pasi kanë kaluar 62 minuta nga hyrja e planifikuar.
  Jo tregtim paper me kuota ekzekutimi të çastit, jo Binance Demo.
  Pas 14 ditësh ose 120 regjistrimeve ndalen regjistrimet e reja,
  edhe kur disa janë të vonuara. Ndalo manualisht kur dëshiron;
  rastet në pritje përpunohen deri në përfundim. Regjistrimi
  vazhdon edhe kur tab-i mbyllet; restart-i rikthen studimin dhe
  rastet e regjistruara. Nuk shpik raste të humbura gjatë restart-it.
  Nëse mungon historiku, maksimumi 3 tentativa, pastaj DATA_GAP.
- Renditja sipas PNL bazë dhe vendimi: DATA_GAP, INSUFFICIENT,
  REJECTED ose CANDIDATE. Për kandidat duhen të paktën 50 mbyllje
  bazë dhe stres, 20 në segmentin fundor secili, PNL pozitive dhe
  PF > 1 (ose fitime pa humbje) në të gjitha dhe në fundin,
  pa boshllëqe të verifikimit. Këto janë pragje kërkimore, jo
  probabilitet i suksesit. Nuk bëhet përzgjedhje apo aktivizim real.
  30% fundore nuk është e pavarur nëse datat janë testuar më herët.
- **Binance Demo**: kontroll i veçantë vetëm lexim për llogari/çift,
  leverage, spread, filtra, kufirin ditor. Hap modulin ekzistues
  Binance Demo V16 për testin manual pa pozicion të V14/V15.
  Strategjitë e V16 nuk dërgohen automatikisht në Demo. Kufiri
  fillestar ditor Demo nuk ndryshon dhe nuk anashkalohet.
- Ruajtje e veçantë atomike në DATA_DIR/strategy16.json, maksimumi
  8 raporte të përfunduara plus studimi aktual. Shkarko JSON para
  zëvendësimit të raporteve të vjetra. Një Replay në proces nuk
  rikthehet pas restart-it; raportet e përfunduara ruhen.
  Arkivi origjinal nuk shkruhet nga V16. V16 nis OFF pa studim.
  Vetëm një punë historike (backtest/Replay/V11/V16) në të njëjtën
  kohë; vlerësimi V16 është i kufizuar në një rast/minutë ndërsa
  regjistrimi vazhdon. Ndarja e punëve ul ngarkesën, por nuk
  garanton mungesën e vonesave, sidomos nën limitet e Binance.
  Asnjë ndryshim në research.json, arkivat ndjson, lab11.json,
  portfolio12.json apo demo13.json kur aktivizohet V16.
- Nuk ka variabla ose varësi të reja; /health kontrollon edhe
  strategy16.js. Mos e ndrysho DATA_DIR dhe mos fshi volume /data.
  Asnjë deploy nuk është bërë. Me një instancë Railway, deploy
  mund të krijojë boshllëk kohor edhe kur volume ruan të dhënat.
- Testet lokale përdorin përgjigje të simuluara të Binance dhe
  folderë të përkohshëm, jo llogarinë apo serverin prod.

## V0.17.0 — paketa e bashkuar për kërkim dhe validim

Përmban të gjitha funksionet e V15/V16. Nuk kërkon deploy të
versioneve ndërmjetëse. Nuk shton transport për para reale; moduli
ekzistues Binance Demo mbetet i veçuar dhe me kufijtë e tij.

- Strategjitë V17: tre modele fillestare eksperimentale
  (Trend · kosto, Pullback · mbrojtje, Range · ATR).
  Mund të kopjosh dhe të ruash variante me parametra të ndryshëm
  pa ndryshuar kodin apo bërë deploy. Filtrat e rinj: volatiliteti,
  intervalet UTC prej 8 orësh, funding dhe rritja e OI. Funding/OI
  kërkojnë kontekst të vlefshëm para sinjalit. Modelet janë hipoteza,
  jo rekomandime. Studimet prospektive 7/14/30 ditë, kufiri 120/240
  regjistrime (përfshirë ato të vonuara), deri 6 variante plus kontroll.
  Mbyllja e studimit nuk ndal mbledhjen origjinale.
- Replay i zgjeruar: LIVE 1/3/7/14 ditë, ose LIVE + kopje rezervë
  edhe 30/60 ditë, maksimumi 120 raste. Data fundore UTC opsionale,
  maksimumi 90 ditë prapa; nuk përfshihet dita e zgjedhur.
  Kopjet e sinjaleve bashkohen me arkivin ekzistues; ID identike
  bashkohen kur fushat e pandryshueshme përputhen, konfliktet dhe
  formatet e pavlefshme përjashtohen. Shfaqen ditët me snapshot,
  skedarët e pavlefshëm dhe konfliktet; mbulimi nuk është i garantuar.
  Periudha më e gjatë nuk krijon historik të paarkivuar. Raporti është
  retrospektiv edhe nëse segmenti fundor rezulton pozitiv.
- Validimi & arkivi V17: analizë vetëm lexim e raporteve të
  laboratorit. Kriteret e kandidatit janë eksperimentale dhe më të
  rrepta se filtri V16: studim prospektiv i përfunduar; minimum 90%
  e regjistrimeve para hyrjes, zero rezultate të paverifikuara,
  të paktën 50 mbyllje në bazë dhe stres, 20 pas ndarjes 70/30
  plus embargo 60 min, 10 ditë me tregtime, tri blloqe kronologjike
  pozitive (>=5 tregtime secili), PNL > 0 dhe PF > 1 pas kostove
  (ose fitime pa humbje), PNL mbi kontrollin në të njëjtën mostër
  (filtrimi = zero, jo fitore), asnjë ditë mbi 50% të shumës së
  ditëve neto pozitive, dhe për BOTH të paktën 10 mbyllje e PNL
  pozitive për secilin BTC/ETH. Edhe portofoli virtual duhet të
  ketë të paktën 20 mbyllje, PNL pozitive, asnjë bllokim apo
  rezultat në pritje. Analiza përfshin ndarjet sipas çiftit,
  drejtimit, ditës dhe tre blloqeve. Pragjet nuk japin probabilitet
  fitimi apo rëndësi statistikore. Raportet e vjetra pa timestamp
  të marrjes së rezultatit nuk kalojnë validimin prospektiv.
  Asnjë kandidat nuk aktivizon tregtim.
- Portofoli virtual konservativ i V17: kapital i veçantë 1000
  USDT për çdo variant dhe skenar, nominal 100 USDT, x1. Vetëm
  një vend i përbashkët BTC/ETH në çdo skenar; edhe një sinjal që
  më vonë filtrohet rezervon vendin deri në shlyerjen e modeluar.
  Replay rezervon 60 min; prospektivi pret edhe momentin e
  regjistrimit të rezultatit. Nuk përdor kohën e daljes së njohur
  më vonë për të liruar vendin më herët. PNL dhe drawdown bazohen
  në shlyerje, jo në ekstremet intraminutë. Kufiri ditor i modeluar
  2% kontrollohet pas shlyerjes; mund të tejkalohet. Nuk simulon
  risk për pozicion, order book të ekzekutimit, margin ose
  likuidime. Rezultatet nuk janë PNL real.
- Kopjet rezervë: OFF kur instalohet për herë të parë. Aktivizo
  te Validimi & arkivi V17 kur të verifikosh hapësirën. Kopjon
  vetëm ditë UTC të përfunduara dhe snapshot-et e sinjaleve më
  të vjetra se dy ditë, më të vjetrat fillimisht. Të dhënat
  origjinale dhe afati i tyre 14-ditor mbeten të pandryshuara.
  Folderi DATA_DIR/archive17, maksimumi 16/32/64 MiB (64 parazgjedhje),
  6 MiB për skedar, minimum 128 MiB hapësirë e lirë pas kopjimit,
  një skedar/minutë. Nëse arrihet kufiri, ndalon pa fshirje
  automatike; shkarko skedarët në pajisje. Kopjet në të njëjtin
  volume nuk mbrojnë nga humbja e volume-it. Snapshot-et nuk
  garantojnë që asnjë sinjal nuk mungon. Ditët e fshira më herët
  nuk mund të rikuperohen. Kontrolli dhe kopjimi janë të ndarë
  nga mbledhësi. Nuk garantohen vonesa zero ose hapësirë pa limit.
- Nuk shtohen variabla mjedisi apo varësi të reja. Ngarko vetëm
  kodin. /health kthen 0.17.0, releaseMatch=true kur gjashtë
  shënuesit e versionit përputhen, execution=false. Testet
  lokale përdorin të dhëna të simuluara dhe folderë të përkohshëm.
  Deploy i një instance Railway mund të ketë pauzë të shkurtër;
  ruajtja në volume nuk është garanci për mbledhje pa boshllëqe.

## V0.18.0 FINAL RESEARCH — stabiliteti dhe operacionet

Ky është versioni kumulativ për fazën eksperimentale. Të gjitha
modulet V7–V17 mbeten në paketë; jo një strategji me sukses të
garantuar, jo produkt i certifikuar për tregtim real. Asnjë urdhër
real nuk është aktivizuar. Deri tani është testuar vetëm lokalisht,
me të dhëna të simuluara. Tregtimi Demo mbetet modul i veçantë.

### Qendra V18

- Çdo minutë kontrollon ciklin LIVE, freskinë e matjeve BTC dhe
  ETH, kohën e modifikimit të arkivit dhe gabimet e ruajtjes.
  FRESH kërkon burime AVAILABLE dhe mosha <=180 sekonda.
  Koha e modifikimit është tregues i përafërt, jo kontroll i plotësisë
  së të dhënave. Shih edhe Cilësinë e të dhënave.
- CPU raportohet si % e një bërthame gjatë intervalit; RSS/heap
  janë të Node. Kufiri i RAM raportohet vetëm kur Node e di;
  statfs jep hapësirën e raportuar nga filesystem-i, jo domosdo
  kuotën kontraktuale Railway. Paralajmërime: 85% i një core,
  80% e limitit të njohur të RAM, 90% disk ose <128 MiB i lirë.
- /health mbetet kontroll i procesit dhe shënuesve të versionit.
  /health/collector jep HTTP 200 vetëm kur kontrolli i fundit
  është FRESH, i freskët dhe pa bllokim kritik; ndryshe 503.
  Nuk kthen balancë, kredenciale, strategji apo të dhëna abonentësh.
- Alarmet janë OFF fillimisht. Aktivizo nga Qendra V18 pas
  regjistrimit të njoftimeve në telefon. Probleme të përsëritura
  në dy kontrolle radhazi dhe rikthimi te FRESH njoftohen vetëm
  në pajisjet e pronarit. OFF manual/disabled nuk është push alarm;
  monitori i jashtëm ende e shënon si jo FRESH. Mesazhet e
  dërguara/rezervuara nuk janë garanci që u shfaqën në telefon.
  Nëse aplikacioni fiket ose ruajtja nuk funksionon, push nga
  i njëjti server mund të mos arrijë.
- Raporti ditor: krijohet pas 02:00 UTC për ditën paraardhëse,
  ruhet deri 30 raporte. Numëron sinjalet sipas minutës së hyrjes
  të regjistruara deri në krijim, neto virtuale, përqindje
  fitoresh, profit factor, mungesa dhe pritje. Përfshin BTC/ETH
  dhe rreshtat bazë/stres të studimit V17 aktual nëse ka.
  Nuk plotëson historikun e humbur, nuk e përditëson më vonë
  raportin e ngrirë, nuk provon performancë. Eksporto JSON.
- Data e operacioneve ruhet veçmas në /data/ops18.json. Nuk
  ndryshon as motorin e mbledhjes e as retention-in origjinal.
  Konfigurimi/rikuperimi është i kufizuar në OWNER.

### Backup i enkriptuar .sc18

Shtesë e arkivit 14-ditor dhe kopjeve V17. Ky eksport nuk
zëvendëson kopjet jashtë serverit. Përmban skedarët ekzistues
të qëndrueshëm të aplikacionit të njohur: state.json, research.json,
lab11.json, portfolio12.json, strategy16.json, demo13.json,
push.json, ops18.json, arkivat ditore NDJSON dhe archive17/.
Përfshihen data private (p.sh. hash-e abonentësh dhe çelësat VAPID),
prandaj ruhet vetëm i enkriptuar, jo në GitHub publik.

1. Gjenero dy sekrete të ndryshme rastësore 64-hex në pajisje
   të besuar me Node 22+: `node tools/ops18.mjs keys`.
   Ruaj OPS18_BACKUP_KEY edhe offline, jashtë Railway e GitHub.
   Mos e dërgo asnjërin sekret në chat apo commit.
2. OPS18_BACKUP_KEY vendoset në Railway Variables. Opsionale:
   OPS18_BACKUP_TOKEN për transfer vetëm të backup-it, çelës
   krejt tjetër. Pa token, vetëm OWNER i kyçur mund të eksportojë
   me CSRF. Pa KEY, backup është OFF. Nuk duhen kredenciale Binance.
3. Te Qendra V18 kliko Shkarko backup të enkriptuar. Ruaj .sc18
   në telefon/kompjuter. UI verifikon SHA256 të transferit; kjo
   nuk është provë e dekriptimit. Emri i skedarit nuk përmban sekrete.
4. Verifiko në kompjuter të besuar, me OPS18_BACKUP_KEY si
   variabël mjedisi (jo argument në CLI):
   `node tools/ops18.mjs verify backup.sc18`.
   Kjo provon tag-un AES-256-GCM, strukturën, madhësinë dhe SHA256
   të çdo skedari. Për provë rikuperimi, në një folder të RI
   jashtë volume-it:
   `node tools/ops18.mjs restore backup.sc18 restore-v18`.
   Nuk mbishkruan një folder ekzistues; mos përdor /data.
   Fillo një instancë lokale të izoluar vetëm me
   DISABLE_EXTERNAL_DATA=true, DEMO_TRADING_ENABLED=false,
   DATA_DIR të kopjes dhe kredenciale të testit. Mos përdor
   çelësa realë. Kontrollo /health dhe arkivat. Rikthimi në Railway
   duhet planifikuar veçmas; nuk bëhet automatikisht.
5. Eksporti përfshin vetëm skedarët aktualë të lejuar (maksimumi
   200 skedarë, 32 MiB/skedar, 192 MiB total i papërpunuar).
   Lexon kopje të qëndrueshme individuale dhe prefikse NDJSON
   të plota, por nuk ngrin mbledhjen; skedarët mund të jenë
   kopjuar në momente të ndryshme. Nuk është snapshot transaksional.
   Nëse një burim është i korruptuar, mungon ose tejkalon
   kufirin, eksporti mund të dështojë. Provo më vonë, mos fshi data.
   Maksimumi një eksport çdo 5 min; përgatit skedar të përkohshëm
   të enkriptuar jashtë volume-it dhe e pastron pas transferit
   normal. Restart i papritur mund të lërë skedar të përkohshëm.
   Ngarkesa e leximit, kompresimit dhe kopjimit mund të sjellë
   vonesë, megjithëse mbledhja nuk urdhërohet të ndalet.
6. Nuk përfshin Railway Variables (.env), çelësat e Binance,
   sekretet e sesionit nga env, skedarë të tjerë arbitrarë,
   sesionet në memorie, rezultatet vetëm në RAM ose data tashmë
   të fshira. Ruaj veçmas konfigurimet e nevojshme dhe çelësin.
   Nëse çelësi i enkriptimit humbet, backup-i nuk rikthehet.

### Monitor dhe backup jashtë Railway (opsional, duhet aktivizuar)

`tools/offsite18-workflow.yml` është model, jo automatizim
aktiv. Për ta konfiguruar, krijo repo të VEÇANTË PRIVATE në GitHub,
ngarko përmbajtjen e këtij modeli si
`.github/workflows/offsite18.yml` në degën default, jo në repo
publike të aplikacionit. Te Settings -> Secrets and variables ->
Actions, vendos variablën APP_URL (origjinë e saktë HTTPS, p.sh.
https://example.up.railway.app pa / në fund) dhe secret
OPS18_BACKUP_TOKEN (i njëjti token si Railway, jo KEY).
Mos vendos OPS18_BACKUP_KEY në GitHub. Aktivizo Actions dhe
njoftimet e dështimit (email/web). Nis një run manual së pari:
monitorimi kontrollon /health/collector; me backup=true merr
eksportin. Verifiko manualisht një kopje me KEY offline.

Modeli kontrollon çdo 15 min në minutat 7/22/37/52, plus punë
backup në 03:13 UTC. Kopja e enkriptuar ruhet si artifact 30 ditë
(maksimumi i projektit mund të jetë më i vogël). Transferi
verifikon checksum-in, jo dekriptimin. Kuota dhe faturimi Actions
duhen kontrolluar para aktivizimit; shkarko kopjet periodikisht
në një vend tjetër të sigurt. GitHub schedules mund të vonohen
ose të mos ekzekutohen; njoftimi nuk është garanci në kohë reale.
Monitori i jashtëm do të dështojë edhe për OFF të qëllimshëm
ose STARTING; kjo është e pritshme në mirëmbajtje.

Dokumentacioni i përdorur për workflow dhe njoftime:
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule
- https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs
- https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts

### Rikuperimi dhe kontrolli teknik

- Nëse state.json nuk lexohet ose mungon kur ka të dhëna
  ekzistuese, V18 nuk e zëvendëson: hap vetëm mirëmbajtjen
  OWNER. Bllokon ndryshimet e llogarisë dhe armatosjen Demo,
  ndal push-in normal dhe e shënon gabimin te Qendra V18.
  Mbledhësi ekzistues është i pavarur; nuk është garanci se
  vazhdon nëse vetë volume-i është i paarritshëm ose i mbushur.
  Kontrollo çdo pozicion Demo drejtpërdrejt në Binance Demo.
- Qasja e pronarit, CSRF dhe cookie-t ekzistuese ruhen;
  krahasimi i nënshkrimit me kohë konstante, kufijtë e HTTP,
  HSTS për konfigurimin e sigurt, token backup me fushë vetëm
  eksporti dhe kontrolli allowlist i skedarëve. Nuk është
  audit i pavarur sigurie ose test penetrimi. Mbaj secrets vetëm
  në Variables, rishiko lejet API, HTTPS dhe repo private.
- .github/workflows/ci.yml provon npm ci, npm test dhe npm audit
  në Node 22 në pull request dhe push në main; nuk bën deploy,
  nuk përdor çelësa apo të dhëna reale. Prit rezultatin e gjelbër
  para merge. Aktivizo kontrollin e detyrueshëm për main nëse
  GitHub e lejon. Testet lokale V18 nuk janë ekzekutim i CI cloud.
  CI audit i varësive kërkon lidhjen me regjistrin npm.
- Mos bëj deploy të V15/V16/V17 përpara V18. Ndryshimi i
  versionit në një instancë Railway nuk garanton ndërprerje zero.
  Nëse nuk lejohet asnjë pauzë e mbledhjes, mos bëj merge tani.
  Backup-et dhe konfigurimet V18 duan aktivizim pas deploy-it.
