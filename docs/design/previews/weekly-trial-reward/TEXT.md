# The rewarded Weekly Trial attempt: every line of text

Read from the three language packs (`public/i18n/en.json`, `es.json`, `ja.json`) against `main`. Words in `{{ }}` are filled in by the game.

## Reworded lines (5)

| Key | Language | Old | New |
|---|---|---|---|
| `dungeon_select.info.seeded_rule.unlimited` | en | Try as often as you like. Your best run of the week counts. | Practice as often as you like. Signed in, one attempt a week is rewarded, and you say which before it starts. |
| `dungeon_select.info.seeded_rule.unlimited` | es | Inténtalo cuantas veces quieras. Cuenta tu mejor intento de la semana. | Practica cuantas veces quieras. Con sesión iniciada, un intento a la semana tiene premio, y dices cuál antes de que empiece. |
| `dungeon_select.info.seeded_rule.unlimited` | ja | 何度でも挑戦できます。今週のベスト記録が残ります。 | 練習は何度でもできます。サインインしていれば、週に1回だけごほうび挑戦ができ、始める前に選びます。 |
| `set_out.seeded.panel.what_weekly` | en | {{floors}} floors in the Pit's shape, played with the week's preset team and bag. Try as often as you like: your best run counts. | {{floors}} floors in the Pit's shape, played with the week's preset team and bag. Try as often as you like: your best run is kept. |
| `set_out.seeded.panel.what_weekly` | es | {{floors}} pisos con la forma del Pozo, con el equipo y la bolsa fijados para la semana. Inténtalo cuantas veces quieras: cuenta tu mejor intento. | {{floors}} pisos con la forma del Pozo, con el equipo y la bolsa fijados para la semana. Inténtalo cuantas veces quieras: se guarda tu mejor intento. |
| `set_out.seeded.panel.what_weekly` | ja | 試練の穴と同じ形の{{floors}}フロアを、今週決められたチームとバッグで挑みます。何度でも挑戦でき、ベスト記録が残ります。 | 試練の穴と同じ形の{{floors}}フロアを、今週決められたチームとバッグで挑みます。何度でも挑戦でき、ベスト記録が残ります。 |
| `dungeon.seeded.board.public.about` | en | Everyone's best attempt at this week's trial, deepest floor first, then the fastest time to it by the server's clock. Only finished attempts are listed. | Everyone's rewarded attempt at this week's trial, deepest floor first, then the fastest time to it by the server's clock. Only finished attempts are listed. |
| `dungeon.seeded.board.public.about` | es | El mejor intento de cada jugador en la prueba de esta semana: primero el piso más hondo, luego el tiempo más rápido hasta él según el reloj del servidor. Solo aparecen los intentos terminados. | El intento con premio de cada jugador en la prueba de esta semana: primero el piso más hondo, luego el tiempo más rápido hasta él según el reloj del servidor. Solo aparecen los intentos terminados. |
| `dungeon.seeded.board.public.about` | ja | 今週のしれんの、プレイヤーごとのベスト記録です。到達階の深い順、同じなら、サーバーの時計で速い順。終わった挑戦だけが載ります。 | 今週のしれんの、プレイヤーごとのごほうび挑戦です。到達階の深い順、同じなら、サーバーの時計で速い順。終わった挑戦だけが載ります。 |
| `dungeon.seeded.board.public.empty` | en | Nobody has finished this week's trial yet. | Nobody has finished this week's rewarded attempt yet. |
| `dungeon.seeded.board.public.empty` | es | Nadie ha terminado todavía la prueba de esta semana. | Nadie ha terminado todavía el intento con premio de esta semana. |
| `dungeon.seeded.board.public.empty` | ja | 今週のしれんを終えた人は、まだいません。 | 今週のごほうび挑戦を終えた人は、まだいません。 |
| `dungeon.seeded.board.public.own` | en | Your best this week | Your rewarded attempt this week |
| `dungeon.seeded.board.public.own` | es | Tu mejor intento esta semana | Tu intento con premio de esta semana |
| `dungeon.seeded.board.public.own` | ja | 今週のあなたのベスト | 今週のあなたのごほうび挑戦 |

## New lines (63)

The last column names the old line a new one is shown instead of. That old line is unchanged and still used elsewhere (the Daily Descent, a practice attempt, a week with no reward to speak of).

| Key | English | Spanish | Japanese | Shown instead of |
|---|---|---|---|---|
| `dungeon_select.info.seeded_rule.keeps_nothing_weekly` | Nothing you find comes home: no levels, recruits, money or items. The rewarded attempt's seals are paid at the Trade Post instead. | No te llevas nada de lo que encuentres: ni niveles, ni reclutas, ni dinero, ni objetos. Los sellos del intento con premio se pagan en la Oficina de trueque. | 見つけたものは持ち帰れません。レベル、仲間、お金、道具もです。ごほうび挑戦の印のぶんは、こうかんポストで支払われます。 | `dungeon_select.info.seeded_rule.keeps_nothing` |
| `set_out.seeded.weekly_blurb_reward` | {{reward}} · {{preset}} · {{status}} · {{left}} | {{reward}} · {{preset}} · {{status}} · {{left}} | {{reward}} · {{preset}} · {{status}} · {{left}} | `set_out.seeded.weekly_blurb` |
| `set_out.seeded.panel.recorded_weekly` | Signed in and online, the server records your attempts. The friends board ranks each player's rewarded attempt of the week only: deepest floor first, then the time the server measured. An attempt started offline is never recorded. | Con sesión iniciada y en línea, el servidor registra tus intentos. La tabla de amigos solo clasifica el intento con premio de la semana de cada jugador: primero el piso más hondo, luego el tiempo que midió el servidor. Un intento empezado sin conexión nunca se registra. | サインインしてオンラインなら、サーバーが挑戦を記録します。フレンドランキングに載るのは、それぞれの今週のごほうび挑戦だけです。到達階の深い順、同じならサーバーが測ったタイム順です。オフラインで始めた挑戦は記録されません。 | `set_out.seeded.panel.recorded` |
| `set_out.seeded.reward.status.unspent` | Rewarded attempt ready | Intento con premio disponible | ごほうび挑戦ができます |  |
| `set_out.seeded.reward.status.in_play` | Rewarded attempt in play | Intento con premio en curso | ごほうび挑戦の途中 |  |
| `set_out.seeded.reward.status.spent` | Practice only: {{seal}} | Solo práctica: {{seal}} | 練習のみ：{{seal}} |  |
| `set_out.seeded.reward.status.spent_open` | Practice only | Solo práctica | 練習のみ |  |
| `set_out.seeded.reward.status.guest` | Sign in to earn this week's seals | Inicia sesión para ganar los sellos de esta semana | サインインすると今週の印がもらえます |  |
| `set_out.seeded.reward.panel.unspent` | This week's one rewarded attempt is still yours. Enter asks which this is: the rewarded attempt, or practice. | El único intento con premio de esta semana sigue siendo tuyo. Entrar te pregunta cuál es este: el intento con premio o práctica. | 今週1回だけのごほうび挑戦がまだ残っています。入るときに、ごほうび挑戦か練習かを選びます。 |  |
| `set_out.seeded.reward.panel.in_play` | The attempt in play is this week's rewarded one. The seals it has banked are kept, however it ends. | El intento en curso es el que tiene premio esta semana. Conservas los sellos conseguidos, termine como termine. | 途中の挑戦は、今週のごほうび挑戦です。手に入れた印は、どう終わってもなくなりません。 |  |
| `set_out.seeded.reward.panel.spent` | This week's rewarded attempt reached {{seal}} and paid {{poke}} Poké at the Trade Post. Every other attempt this week is practice. | El intento con premio de esta semana llegó a {{seal}} y pagó {{poke}} Pokés en la Oficina de trueque. Los demás intentos de esta semana son de práctica. | 今週のごほうび挑戦は{{seal}}に届き、こうかんポストで{{poke}}ポケが支払われました。今週のほかの挑戦は練習です。 |  |
| `set_out.seeded.reward.panel.spent_none` | This week's rewarded attempt ended before its first seal. Every other attempt this week is practice. | El intento con premio de esta semana terminó antes del primer sello. Los demás intentos de esta semana son de práctica. | 今週のごほうび挑戦は、最初の印の前に終わりました。今週のほかの挑戦は練習です。 |  |
| `set_out.seeded.reward.panel.spent_open` | This week's rewarded attempt is already open, and is paid by the deepest floor the server recorded. Every other attempt this week is practice. | El intento con premio de esta semana ya está abierto, y se paga según el piso más hondo que registró el servidor. Los demás intentos de esta semana son de práctica. | 今週のごほうび挑戦はもう始まっています。サーバーが記録したいちばん深いフロアに応じて支払われます。今週のほかの挑戦は練習です。 |  |
| `set_out.seeded.reward.panel.guest` | Sign in to earn this week's seals. Until then every attempt is practice. | Inicia sesión para ganar los sellos de esta semana. Hasta entonces, todos los intentos son de práctica. | サインインすると今週の印がもらえます。それまでは、どの挑戦も練習です。 |  |
| `set_out.seeded.reward.panel.asking` | Checking whether this week's rewarded attempt is still yours… | Comprobando si aún tienes el intento con premio de esta semana… | 今週のごほうび挑戦が残っているか確認中… |  |
| `set_out.seeded.reward.panel.unanswered` | The server didn't say whether this week's rewarded attempt is still yours. Enter offers to ask again. | El servidor no dijo si aún tienes el intento con premio de esta semana. Entrar te ofrece volver a preguntar. | 今週のごほうび挑戦が残っているか、サーバーから返事がありませんでした。入るときにもう一度確認できます。 |  |
| `set_out.seeded.reward.panel.table` | The rewarded attempt's seals: I at B{{first}}F, II at B{{second}}F, III at B{{third}}F, IV at B{{fourth}}F, and V for taking the last floor's stairs. All five pay {{poke}} Poké and {{items}} Trial Chest items at the Trade Post, and badges for your player card. | Los sellos del intento con premio: I en S{{first}}, II en S{{second}}, III en S{{third}}, IV en S{{fourth}}, y V por tomar las escaleras del último piso. Los cinco pagan {{poke}} Pokés y {{items}} objetos del Cofre de la Prueba en la Oficina de trueque, e insignias para tu tarjeta de jugador. | ごほうび挑戦の印：B{{first}}Fで印I、B{{second}}Fで印II、B{{third}}Fで印III、B{{fourth}}Fで印IV、最下層の階段を下りると印V。5つそろうと、こうかんポストで{{poke}}ポケと、しれんの宝箱の道具が{{items}}個、それにプレイヤーカードのバッジがもらえます。 |  |
| `set_out.seeded.reward.ask.title` | Rewarded attempt or practice? | ¿Intento con premio o práctica? | ごほうび挑戦？それとも練習？ |  |
| `set_out.seeded.reward.ask.body` | You have one rewarded attempt a week, and it pays by the deepest floor it reaches. Practice is the same floors, as often as you like, and pays nothing. | Tienes un intento con premio a la semana, y paga según el piso más hondo al que llegue. La práctica son los mismos pisos, las veces que quieras, y no paga nada. | ごほうび挑戦は週に1回で、到達したいちばん深いフロアに応じてもらえます。練習は同じフロアに何度でも挑めますが、何ももらえません。 |  |
| `set_out.seeded.reward.ask.rewarded` | Rewarded attempt | Intento con premio | ごほうび挑戦 |  |
| `set_out.seeded.reward.ask.practice` | Practice | Práctica | 練習 |  |
| `set_out.seeded.reward.ask.retry` | Try again | Reintentar | もう一度 |  |
| `set_out.seeded.reward.ask.unreachable_title` | The server can't be reached | No se puede contactar con el servidor | サーバーに接続できません |  |
| `set_out.seeded.reward.ask.unreachable_body` | So it can't say whether this week's rewarded attempt is still yours. Try again, or practice: practice pays nothing, and doesn't use the rewarded attempt up. | Así que no puede decir si aún tienes el intento con premio de esta semana. Reinténtalo, o practica: la práctica no paga nada y no gasta el intento con premio. | そのため、今週のごほうび挑戦が残っているかわかりません。もう一度試すか、練習してください。練習では何ももらえませんが、ごほうび挑戦は減りません。 |  |
| `set_out.seeded.reward.confirm.title` | Start the rewarded attempt? | ¿Empezar el intento con premio? | ごほうび挑戦を始めますか？ |  |
| `set_out.seeded.reward.confirm.body` | This is your one rewarded attempt this week. It counts however it ends. | Este es tu único intento con premio de esta semana. Cuenta, termine como termine. | 今週1回だけのごほうび挑戦です。どう終わっても、これで1回になります。 |  |
| `set_out.seeded.reward.confirm.go` | Start it | Empezar | 始める |  |
| `set_out.seeded.reward.confirm.back` | Not yet | Todavía no | まだ |  |
| `story.hub.seeded.reward.spent_title` | Already used this week | Ya usado esta semana | 今週はもう使いました |  |
| `story.hub.seeded.reward.spent_body` | This week's rewarded attempt was already opened on this account, maybe on another device. You can still practice. | El intento con premio de esta semana ya se abrió en esta cuenta, quizá en otro dispositivo. Aún puedes practicar. | このアカウントでは今週のごほうび挑戦がもう始まっています（別の端末かもしれません）。練習はできます。 |  |
| `story.hub.seeded.reward.no_answer_title` | The server didn't answer | El servidor no respondió | サーバーから返事がありません |  |
| `story.hub.seeded.reward.no_answer_body` | Your rewarded attempt hasn't started. If the server did open it, Try again brings that same attempt back. An offline practice isn't recorded and pays nothing. | Tu intento con premio no ha empezado. Si el servidor llegó a abrirlo, Reintentar recupera ese mismo intento. Una práctica sin conexión no se registra ni paga nada. | ごほうび挑戦はまだ始まっていません。サーバー側で始まっていた場合も、「もう一度」で同じ挑戦に戻れます。オフラインの練習は記録されず、何ももらえません。 |  |
| `story.hub.seeded.reward.retry` | Try again | Reintentar | もう一度 |  |
| `story.hub.seeded.reward.practice` | Practice | Práctica | 練習 |  |
| `story.hub.seeded.reward.practice_offline` | Practice offline | Practicar sin conexión | オフラインで練習 |  |
| `story.player-card.badges.trial-explorer.name` | Trial Explorer | Explorador de la Prueba | しれんの探検家 |  |
| `story.player-card.badges.trial-explorer.about` | Reached B25F in a rewarded Weekly Trial attempt. | Llegó a S25 en un intento con premio de la Prueba semanal. | ウィークリー しれんのごほうび挑戦でB25Fにたどり着きました。 |  |
| `story.player-card.badges.trial-expert.name` | Trial Expert | Experto de la Prueba | しれんの達人 |  |
| `story.player-card.badges.trial-expert.about` | Reached B50F in a rewarded Weekly Trial attempt. | Llegó a S50 en un intento con premio de la Prueba semanal. | ウィークリー しれんのごほうび挑戦でB50Fにたどり着きました。 |  |
| `story.player-card.badges.trial-master.name` | Trial Master | Maestro de la Prueba | しれんのマスター |  |
| `story.player-card.badges.trial-master.about` | Cleared all 99 floors in a rewarded Weekly Trial attempt. | Superó los 99 pisos en un intento con premio de la Prueba semanal. | ウィークリー しれんのごほうび挑戦で、全99フロアを踏破しました。 |  |
| `story.player-card.badges.trial-veteran.name` | Trial Veteran | Veterano de la Prueba | しれんのベテラン |  |
| `story.player-card.badges.trial-veteran.about` | Reached B25F in the rewarded Weekly Trial attempt in ten different weeks. | Llegó a S25 en el intento con premio de la Prueba semanal en diez semanas distintas. | 10週にわたって、ウィークリー しれんのごほうび挑戦でB25Fにたどり着きました。 |  |
| `dungeon.log.seeded.seal-banked` | Seal {{seal}} banked: {{poke}} Poké waiting at the Post. | Sello {{seal}} asegurado: {{poke}} Pokés te esperan en la Oficina de trueque. | 印{{seal}}を手に入れた！ こうかんポストで{{poke}}ポケが待っている。 |  |
| `dungeon.log.seeded.seal-banked-chest` | Seal {{seal}} banked: {{poke}} Poké and a Trial Chest item waiting at the Post. | Sello {{seal}} asegurado: {{poke}} Pokés y un objeto del Cofre de la Prueba te esperan en la Oficina de trueque. | 印{{seal}}を手に入れた！ こうかんポストで{{poke}}ポケと、しれんの宝箱の道具が待っている。 |  |
| `dungeon.seeded.give-up.body_rewarded` | A seeded run can't be saved for later. Leaving ends this week's rewarded attempt here. The seals it has banked are kept. | Una partida con semilla no se puede guardar para luego. Si sales, el intento con premio de esta semana termina aquí. Conservas los sellos conseguidos. | シードの ダンジョンは とちゅうで セーブできません。 でると こんしゅうの ごほうび挑戦は ここで おわり。 てに いれた 印は なくなりません。 | `dungeon.seeded.give-up.body` |
| `dungeon.seeded.seal.name` | Seal {{seal}} | Sello {{seal}} | 印{{seal}} |  |
| `dungeon.seeded.seal.none` | No seal | Sin sello | 印なし |  |
| `dungeon.seeded.reward.heading_paid` | This week's rewarded attempt | El intento con premio de esta semana | 今週のごほうび挑戦 |  |
| `dungeon.seeded.reward.heading_practice` | A rewarded attempt would have paid | Un intento con premio habría pagado | ごほうび挑戦ならもらえたもの |  |
| `dungeon.seeded.reward.no_seal` | No seal: the first one is at B{{floor}}F. | Sin sello: el primero está en S{{floor}}. | 印なし：最初の印はB{{floor}}Fです。 |  |
| `dungeon.seeded.reward.poke` | {{poke}} Poké, in your vault wallet at the Trade Post | {{poke}} Pokés, en el monedero de tu cámara en la Oficina de trueque | {{poke}}ポケ（こうかんポストの金庫のおサイフ） |  |
| `dungeon.seeded.reward.withheld` | No Poké or items were credited to your vault. | No se ingresaron Pokés ni objetos en tu cámara. | ポケと道具は金庫に入りませんでした。 |  |
| `dungeon.seeded.reward.item` | {{item}} ×{{count}} from the Trial Chest, in your vault | {{item}} ×{{count}} del Cofre de la Prueba, en tu cámara | {{item}} ×{{count}}（しれんの宝箱から金庫へ） |  |
| `dungeon.seeded.reward.badge` | New badge: {{badge}} | Insignia nueva: {{badge}} | 新しいバッジ：{{badge}} |  |
| `dungeon.seeded.reward.would_poke` | {{poke}} Poké at the Trade Post | {{poke}} Pokés en la Oficina de trueque | こうかんポストで{{poke}}ポケ |  |
| `dungeon.seeded.reward.would_items` | Items from the Trial Chest: {{count}} | Objetos del Cofre de la Prueba: {{count}} | しれんの宝箱の道具：{{count}}個 |  |
| `dungeon.seeded.reward.would_badge` | Badge, the first time: {{badge}} | Insignia, la primera vez: {{badge}} | 初めてならバッジ：{{badge}} |  |
| `dungeon.seeded.reward.waiting` | The server pays by the deepest floor it recorded. Open Set Out Exploring while you're online to see what this attempt earned. | El servidor paga según el piso más hondo que registró. Abre la salida a explorar con conexión para ver qué ganó este intento. | サーバーが記録したいちばん深いフロアに応じて支払われます。オンラインのときに出発ゲートを開くと、この挑戦の結果がわかります。 |  |
| `dungeon.seeded.record.recorded_practice` | Recorded: B{{floor}}F in {{time}} by the server's clock. A practice attempt is on no board. | Registrado: S{{floor}} en {{time}} según el reloj del servidor. Un intento de práctica no aparece en ninguna tabla. | 記録しました：サーバーの時計でB{{floor}}F、{{time}}。練習の挑戦はランキングに載りません。 | `dungeon.seeded.record.recorded` |
| `dungeon.seeded.board.about_weekly` | Your and your friends' rewarded attempts this week, deepest floor first, then the fastest time to it by the server's clock. Practice isn't listed. | Tu intento con premio de esta semana y los de tus amigos: primero el piso más hondo, luego el tiempo más rápido hasta él según el reloj del servidor. La práctica no aparece. | あなたとフレンドの、今週のごほうび挑戦です。到達階の深い順、同じなら、サーバーの時計で速い順。練習は載りません。 | `dungeon.seeded.board.about` |
| `dungeon.seeded.board.empty_weekly` | Nobody on your friends list has finished this week's rewarded attempt yet. | Nadie de tu lista de amigos ha terminado todavía el intento con premio de esta semana. | フレンドリストの中で、今週のごほうび挑戦を終えた人はまだいません。 | `dungeon.seeded.board.empty` |
| `dungeon.seeded.board.col.seal` | Seal | Sello | 印 |  |
