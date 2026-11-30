# 101 Okey (yerel ağ)

Ek paket gerekmez, sadece Node.js (18+) yeter.

## Çalıştırma

`baslat.bat` dosyasına çift tıkla (ya da `node server.js`). Port **3079**.

Pencerede iki adres yazar:

- `http://localhost:3079` → sen
- `http://192.168.x.x:3079` → arkadaşların (aynı ağda olmalılar)

**Botlar:** lobide masa sahibi "+ Bot ekle" ile masayı (4 kişiye kadar) botla tamamlar, "Çıkar" ile atar. Tek başına deneme yapmak için de 3 bot ekleyip oynayabilirsin. Botlar sırası gelince ~1 sn içinde oynar. Yandaki taşla 101 (ya da 5 çift) yapabiliyorsa yandan alıp açar (ceza ev kuralına göre taşı atana yazılır); açtıktan sonra yandaki taş işlenebiliyor ya da elindekilerle per oluyorsa yandan alır, yoksa ortadan çeker. Elindeki perler 101'e ulaşınca hemen açar, 101 yoksa ama 5 çifti varsa çift açar. Açtıktan sonra yeni per/çift indirir, masadaki perlere taş işler, okey alabiliyorsa alır. Atarken okeyi, işlek taşı ve per/çift adayı taşları tutar, kalanlar arasından **rastgele** atar. Söz vermez. Puanları normal yazılır.

Windows ilk açılışta güvenlik duvarı izni sorarsa **Özel ağlar**'a izin ver. Sormaz ve arkadaşların bağlanamazsa yönetici PowerShell'de:

```
netsh advfirewall firewall add rule name="Okey101" dir=in action=allow protocol=TCP localport=3079
```

Başka port için: `set PORT=4000 && node server.js`

## Masa sahibi ve izleyiciler

- **Masa sahibi her zaman sunucunun çalıştığı bilgisayardan giren kişidir** (localhost ya da o PC'nin kendi IP'si). IP ile bağlanan arkadaşlar, kim önce girerse girsin yetki alamaz.
- Masa sahibi çıkarsa yetki kimseye geçmez. Kimse başlatamaz ya da ayar değiştiremez. Masa sahibi aynı bilgisayardan tekrar girince yetki yine ona gelir.
- Masada 4 kişi varken ya da oyun sürerken gelenler **izleyici** olur. İzleyici masayı, açılan perleri, atılan taşları, sırayı, süreyi ve puanları canlı görür, kimsenin ıstakasını göremez.
- Lobide masa sahibi oyuncuyu **İzleyici yap**, izleyiciyi **Masaya al** ile yer değiştirir. Boş yer varsa izleyici kendisi de **Masaya otur** diyebilir. İzleyiciler oyun sırasında da çıkarılabilir, oyuncular sadece lobide.
- Lobide **Çıkış** seni masadan gerçekten çıkarır. Bağlantı koptuysa aynı isimle girince yerine dönersin. O isim o an bağlıysa "isim kullanılıyor" uyarısı çıkar.
- **Oyun sırasında "Oyundan çık"**: "tekrar bağlanamazsın" uyarısı çıkar. Onaylarsan bağlantın tamamen kopar, oturumun geçersiz olur, aynı isimle o oyuna giremezsin. Yerin "Ayrıldı" olarak kalır, sırası gelince 1,5 sn içinde otomatik oynanır, puanı normal yazılır. Oyun lobiye dönünce ayrılanlar silinir. **Masada hiç gerçek oyuncu kalmazsa** (ör. 3 botla tek başına oynarken çıkarsan) oyun kendiliğinden lobiye döner, botlar masada kalır; aynı isimle tekrar girip yeni masa açabilirsin. Masa sahibi oyun ortasında çıkarsa sunucu PC'sinden başka bir isimle girerek yetkiyi geri alabilir.

## Masa ayarları (masa sahibi lobide seçer)

| Ayar | Seçenekler |
|---|---|
| Yardım | Okey hiçbir modda yazılmaz, masada sadece gösterge durur. **Yardımsız** (varsayılan): başka yardım yok. **Yardımlı**: ıstakadaki okey taşı ★ işaretli, "Seri diz / Çift diz" butonları var. Seri diz en yüksek puanlı per dizilimini bulur: gerekirse bir taşı başka perden alır (1-2-3-4 + iki 1 → 2-3-4 ve 1-1-1), okeyi de boşluğa/uca yerleştirir. Puan göstergesi iki modda da var (aşağıda). |
| El sayısı | Sınırsız, 1, 3, 5, 7, 9, 11. Son el bitince "Oyun bitti" ve sıralama çıkar. |
| Oyun | **Tek** ya da **Eşli** (4 kişi, listede 1-3 ve 2-4 eş). Eşlide takım puanı toplanır, bitirenin eşi el puanı yazmaz. |
| Katlama | **Katlamalı**: açış barajı her açışta yükselir: biri 120 ile seri açtıysa sonraki seri açan en az 121 ile açmalı; biri 5 çiftle açtıysa sonraki çift açan en az 6 çift açmalı (baraj her elde 101 / 5 çifte döner). "Aç" ve "Çift aç" butonları her zaman basılabilir, butonda "açtığın/baraj" yazar; barajın altında açmaya çalışan **100 ceza** yer, taşları masada kırmızı "açamadı" olarak görünür ve "Geri topla" ile ıstakaya döner (geri toplamadan taş atarsan kendiliğinden döner). Ayrıca okeyle / elden / çiftle bitirme ×2. **Katlamasız**: baraj sabit 101 / 5 çift, yetersizken buton kapalı, bitirme katlaması yok. Çift açanın elinde kalan **her iki modda** ×2 sayılır. |
| Süre | Süresiz, 15, 30 (varsayılan), 45, 60 sn. Süre çubuğu geri akar, son 10 sn kırmızı. Süre dolarsa otomatik oynanır: ortadan çekilip çekilen taş atılır (yandan alınıp kullanılmamış taş varsa cezasız geri bırakılır). Açınca (ya da yeni per indirince) o tura +30 sn ek süre eklenir, turda en fazla bir kez (`OPEN_BONUS_SEC`). |

## Oynanış

- Masa sahibi ayarları ve oturma sırasını belirler, oyunu ve sonraki eli başlatır. 2–4 kişi oynanır.
- Istakada taşları sürükleyerek dizersin. **Boşlukla ayrılan her grup bir per sayılır.**
- **Puan göstergesi** (her iki modda): ıstakadaki perlerin toplamı ve çift sayısı yazar. Per 101'i geçince "açınca elde kalan", 5 çift olunca "elde kalan" ve katlamalıda ×2 hali yazar. Açtıktan sonra "elde kalan" yazar (çift açtıysan ×2 hali de).
- Ortadan çekmek için desteye, yandan almak için soldakinin attığı taşa tıkla. İstersen desteyi ya da yandaki taşı basılı tutup ıstakanda istediğin boşluğa sürükle, taş oraya yerleşir.
- Taş atmak için taşı "Taş at" alanına sürükle ya da taşa çift tıkla.
- **İşleme** (açtığın andan itibaren, açtığın turda da): taşı masaya sürükle ya da taşa bir kez tıkla (taş yukarı kalkar), sonra masaya tıkla. **İşleme otomatiktir:** taşı bir perin üstüne bırakırsan oraya, masanın boş bir yerine bırakırsan taşın uyduğu per kendiliğinden bulunur (önce okey alınabilen yer, sonra kendi perlerin). Hiçbir yere uymuyorsa alt bilgi çıkar. Seçili taşla "TAŞ AT"a tıklarsan taş atılır. Yardımlıda uygun perler yeşil yanar, uymayanlar sönükleşir ve ipucu yazar; yardımsızda hiçbir vurgu/ipucu yoktur. Taş okeyin yerini tutuyorsa okey soru sorulmadan alınır; bu serilerde, perlerde ve **çiftlerde** geçerlidir (örn. masadaki "kırmızı 9 + okey" çiftine gerçek kırmızı 9 koyup okeyi alırsın). **Perde (aynı sayı) okeyi almak için eksik renklerin hepsi konmalı:** 11-11-okey'e konan ilk 11 işlenir (per 4 taş olur), ikinci 11 ile okey alınır; 11-11-11-okey'de tek eksik renk yeter. Çifte 3. taş eklenemez. Yardımlıda ıstakadaki işlek taşlar (açmış olsan da olmasan da) yeşil çerçeve ve "+" ile işaretlenir. Çift açan oyuncu sonraki turlarda "Çift indir" ile yeni çift indirir ve başkalarının seri/perlerine taş işleyebilir. Seri/per ile açan oyuncu "Per indir" kullanır; **masada çift açan biri varsa** "Çift indir" de kullanabilir (çift açan yokken çift indirilemez). Çift indirmesi onu "çift açan" yapmaz (eli ×2 sayılmaz). **Yardımlıda İşle butonu:** açtıktan sonra sıra sendeyken işlenebilir taş varsa "İşle (n)" butonu çıkar. Basınca işlek taşlar sırayla, ıstakadan pere kayarak işlenir; okey alınabiliyorsa önce o alınır. Istakada geçerli bir per/çift grubunda duran taşlara ve okeye dokunulmaz. Kendiliğinden hiçbir şey işlenmez.
- **Ters çevirme:** sadece okey ters çevrilir. Istakadaki okeye ~yarım saniye basılı tut → taş ters döner (düz beyaz), tekrar basılı tut → düzelir. Yardımlı modda okey eline gelince kendiliğinden ters gelir. Sadece senin ekranında görünür, sayfa yenilense de ters kalır.
- Oyun dosyaları güncellenince (sunucu yeniden başlatılsa da başlatılmasa da) açık sayfalar kendini otomatik yeniler, ıstaka dizilimi korunur.
- Sayfa yenilense ya da bağlantı kopsa bile aynı tarayıcıdan oyuna devam edilir. Başka cihazdan aynı isimle girersen yerine dönersin.

## Telefonda oynamak

Telefondan aynı adrese girilir; oyun **yatay** (yan) ekranda oynanır. Telefon dikey tutulursa "Telefonu yan çevir" uyarısı ve "Tam ekran aç" butonu çıkar (Android Chrome'da tam ekranla birlikte yatay kilitlenir; iPhone'da telefonu yan çevirmek yeterli). Yatayda masa, açılan perler, butonlar ve iki sıralı ıstaka kaydırmadan tek ekrana sığar. Puanlar, sohbet, olaylar, radyo, tam ekran ve çıkış butonları sağ üstteki **☰** menüsündedir; okunmamış sohbet mesajı sayısı bu butonda görünür. Taşlar parmakla sürüklenir, okeyi ters çevirmek için basılı tutulur.

## Sohbet ve puanlar

Oyun ekranında sağ panelin üstünde iki buton var. **▼ Puanlar** el el puan tablosunu açar/kapatır (varsayılan kapalı). **💬 Sohbet** masadaki sohbeti açar; kapalıyken gelen mesaj sayısı butonda kırmızı yazar. Mesaj yazıp Enter ya da "Gönder". Yazdığın mesaj 6 sn boyunca isminin üstünde balon içinde görünür (oyuncular için; izleyiciler de yazabilir, sadece sohbette görünür). En fazla 200 karakter. Sohbet lobiye dönülünce ya da yeni oyun başlayınca sıfırlanır. Hangi panelin açık olduğu tarayıcıda hatırlanır.

## Radyo

Sağ alttaki **📻 Radyo** butonu pencere açar. İstasyonu seçip çal/durdur yapılır, ses **− / +**, kaydırma çubuğu ve 🔇 ile ayarlanır. Radyo her oyuncunun kendi tarayıcısında çalar, oyunu etkilemez. Son istasyon ve ses seviyesi hatırlanır. Ekran yenilense de müzik kesilmez.

Hazır istasyonlar: Power Türk, Power Türk Taptaze, Fenomen Türk, Joy Türk, Süper FM, Alem FM, Power Pop, Power Dance, Metro FM, Virgin Radio, Radyo Fenomen, Power Love, Joy FM, Joy Jazz. Listede olmayan bir radyo "+ Kendi radyonu ekle" ile yayın adresi (MP3/AAC, icecast) girilerek eklenir. Liste `public/radio.js` başında. Radyolar yayın adreslerini değiştirirse o istasyon "yayın açılamadı" der.

## Kurallar

- 106 taş, gösterge + 1 okey, sahte okey (✿) okeyin yerini tutar.
- Başlayan 22, diğerleri 21 taş alır.
- Açmak: en az 101 puanlık per/seri ya da en az 5 çift. 1 sadece serinin başında olur (1-2-3); 12-13-1 ve 13-1-2 geçersiz.
- Yandan alınan taş o tur kullanılmak zorunda. Kullanılmazsa "Yandan alınanı geri bırak" ile cezasız geri bırakılır; geri bırakılan taş o tur tekrar yandan alınamaz, ortadan çekilir. Önce yandan alıp sonra söz verirsen o taş söz kapsamına geçer, açmadan tutabilirsin.
- **Ev kuralı:** biri yandan aldığı taşla açarsa ceza **o taşı atan** oyuncuya yazılır. Seri açılırsa taş değeri ×10, çift açılırsa taş değeri ×20. Bu ceza **sadece ilk açışta** yazılır; açtıktan sonra yandan alıp işlemek ya da per/çift indirmek cezasızdır (yandan alınan taş yine o tur kullanılmalıdır).
- **Söz:** açmamış oyuncu, **sadece sırası gelince** "Söz ver" der (onay penceresi açılır) → çifte gidiyor demektir, artık seri açamaz. Söz verdikten sonra yandan aldığı taşı açmadan ıstakada tutup oyuna devam edebilir. Çift açtığında, açılışta kullandığı her yandan alınmış taş için o taşı atana taş değeri ×20 ceza yazılır.
- Açtığın turda da işleyebilirsin (aynı turda açıp bitirmek yine "elden bitti" sayılır).
- Okey atmak 101 ceza, işlek taş atmak 101 ceza.
- **Rakibin okeyini almak:** rakibin perindeki okeyi gerçek taşla değiştirip alırsan o peri açan rakibe 100 ceza yazılır (teklide okeyi aldığın kişiye, eşlide rakip takıma bir kez). Kendi perinden ya da eşinin perinden okey almak cezasızdır (`OKEY_TAKE_PENALTY`).
- **Açış primi** (ilk açışta, el sonu puanından düşülür; eşlide açan oyuncuya yani takıma bir kez yazılır): 7–8 çiftle açan −100, 9 ve üstü çiftle açan −200; 150–179 ile seri/per açan −100, 180 ve üstü ile açan −200 (`PAIR_BONUS`, `RUN_BONUS`). Ekranda "prim" olarak görünür.
- **Söz verenin taşı:** söz veren oyuncunun attığı taşı yandan sadece çift açmış, söz vermiş ya da henüz açmamış oyuncu alabilir. Seri açmış oyuncu alamaz, uyarı çıkar. Açmamış oyuncu alırsa o taşla sadece çift açabilir; seri açmaya çalışırsa uyarı çıkar, çift açmalı ya da taşı geri bırakmalıdır.
- El sonu: bitiren −101. Açan oyuncunun elinde kalan gerçek okey **100** sayılır (sahte okey yerine geçtiği taşın değeri kadar; `OKEY_HAND_VALUE`). Açmayan 202 (söz verip açamayan buna ek +101 ceza alır, toplam 303; eşli oyunda eşi bitirdiyse yazılmaz). Açan elindeki taşların toplamını yazar, çift açan ×2 (katlamalı da katlamasız da).
- Katlamalı modda okey atarak bitirmek, elden bitmek (aynı turda açıp bitirmek) ve çiftle bitirmek puanları ikiye katlar, birlikte olursa çarpılır (okeyle + elden = ×4, üçü birden = ×8). Katlama bitirenin −101'ine ve diğer herkesin puanına uygulanır. El sonu ekranında sebebi yazar.
- Ortadaki taşlar biterse el kazanansız biter, herkes elindekini yazar.
- El bitince puan tablosu 5 sn görünür, geri sayımla yeni el kendiliğinden başlar (`NEXT_ROUND_SEC`). Masa sahibi "Hemen başlat" ile beklemeden geçebilir. Son el bittiyse otomatik geçiş olmaz.
- En düşük toplam puan kazanır.

Kural sabitleri `server.js` başında: `OPEN_MIN`, `PAIR_MIN`, `SIDE_RUN_MULT`, `SIDE_PAIR_MULT`.
