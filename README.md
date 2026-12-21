# Scalping AI PRO — versioni 0.7.0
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
