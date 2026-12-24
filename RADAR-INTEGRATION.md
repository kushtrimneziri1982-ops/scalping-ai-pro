# Scalping AI PRO V18 — Radar + Early Detection, grafikët Futures
Patch-i i izoluar i bazuar në commit-in e publikuar të njoftimeve d6f4f05. Nuk ndryshon scan(), market.js, risk, research, strategjitë, demo, sistemin e njoftimeve, arkivat, volumes, ose çelësat ekzistues. Pa ekzekutim real.

## Grafikët
- Pronar: Grafikët & analiza → kërko coin → zgjidh nga katalogu zyrtar i kontratave aktive Binance USD-M me quote/margin USDT. Perpetual, TradFi (shënuar veçmas) dhe kontratat me datë të vlefshme kur ekzistojnë.
- Intervalet 1m, 3m, 5m, 15m, 1h, 4h. Candlesticks vetëm të mbyllura, pa interpolim. Çmimet e vogla nuk rrumbullakosen në 0.00.
- Katalog kontrollohet në server; asnjë kërkesë klines për simbol të pavlefshëm. Nëse katalogu nuk verifikohet, mos shfaq të dhëna artificiale.
- Nëse ka më pak se 205 qirinj të vlefshëm, vizato qirinjtë, por mos llogarit EMA/ADX/RSI/zonat e pakualifikuara. Konteksti i Laboratorit LIVE mbetet BTC/ETH kur ka të dhëna; mungesa e kontekstit te altcoin-et shënohet qartë. Grafikët nuk e ndryshojnë sinjalin e skanerit ekzistues.
- API owner-only; cache grafikësh i kufizuar 32, një kërkesë në proces, minimumi 5 sekonda ndërmjet kërkesave, katalog 5 minuta.

## Radar
- Owner-only te menuja **Altcoin Radar + Early**. Në nisje OFF; aktivizo manualisht për 5, 10, 15 ose 30 minuta.
- Worker i izoluar me ekzekutim vetëm virtual/public WS. Rregullat e Radar v0.2 janë portuar nga laboratori Python; funksioni origjinal detect() i Early Detection është kopjuar pa ndryshuar pragjet. Katalog aktiv Perpetual/TradFi. 100 simbole për lidhje aggregate; një listë dinamike maksimumi 24 për depth20/mark/order flow. Nuk pretendon të ketë order book për gjithë katalogun.
- 180 sekonda warmup Radar, 31 sekonda të vlefshme Early. Konfirmim i njëjtë deri 90 sekonda pas alarmit. Kandidat i parë për coin/120s, max 12 aktivë, 300 për seancë. Nuk mbush kuota, nuk hap pozicione reale.
- Kontroll dhe filtër: 1000 USDT margin, x1/x3/x5, TP +30/+50 neto, SL -50, trailing 50% pas +20 neto, tarifa 0.05%/anë dhe slippage 0.1%/0.2%. Kuota e mëvonshme dhe sasia e dukshme duhen; censurim për funding/kufij të dhënash. PNL vetëm për mbyllje virtuale, jo për profile të kombinuara. Nuk është strategji e validuar.
- Raporti i kufizuar në kujtesën e serverit, maksimumi 80 kandidatët e fundit në panel, shkarkim JSON i plotë pas përfundimit (deri 300 raste me profile), para seancës së re. Asnjë shkrim në arkivat V18. Worker ka kufij të kujtesës dhe afat automatik; nisja realisht mund të përdorë burime shtesë. Asnjë nisje automatike apo monitorim 24/7.
- OI nuk matet në këtë worker; nuk quhet i verifikuar në panel.

## Instalimi i kujdesshëm
Patch-i nuk është publikuar. Mbeten të njëjtat variabla, volume /data dhe shërbime; deploy normal rinis vetëm V18 për pak kohë. Para miratimit dhe publikimit verifiko HEAD të GitHub, deployment aktiv, volume; backup manual Railway aktualisht nuk disponohet në planin e përdoruesit. Testo pastaj health/collector dhe chart/worker në mjedisin e prodhimit. Android fizik nuk është verifikuar.
