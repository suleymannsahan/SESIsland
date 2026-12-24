<div align="center">

**Türkçe** · [English](README.en.md)

<img src="docs/logo.png" width="96" alt="Ada simgesi">

# Ada

**Bilgisayarınla Türkçe konuş, o yapsın.**<br>
Windows için sesli asistan ve ekranın üstünde yaşayan küçük bir ada.

<br>

<a href="https://github.com/suleymannsahan/SESIsland/releases/latest/download/Ada-Setup.exe">
  <img src="https://img.shields.io/badge/Windows%20i%C3%A7in%20indir-Ada%20Setup-5cc8c4?style=for-the-badge&logo=windows11&logoColor=white&labelColor=1a2533" height="44" alt="Windows için indir">
</a>

<br><br>

<a href="https://github.com/suleymannsahan/SESIsland/releases/latest"><img src="https://img.shields.io/github/v/release/suleymannsahan/SESIsland?style=flat-square&label=s%C3%BCr%C3%BCm&color=1a2533" alt="Son sürüm"></a>
<img src="https://img.shields.io/badge/Windows-10%20%2F%2011-1a2533?style=flat-square" alt="Windows 10 / 11">
<a href="https://github.com/suleymannsahan/SESIsland/releases"><img src="https://img.shields.io/github/downloads/suleymannsahan/SESIsland/total?style=flat-square&label=indirme&color=1a2533" alt="Toplam indirme"></a>
<a href="https://github.com/suleymannsahan/SESIsland/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/suleymannsahan/SESIsland/ci.yml?style=flat-square&label=test" alt="Test durumu"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/lisans-MIT-1a2533?style=flat-square" alt="MIT lisansı"></a>

<br><br>

<img src="docs/asistan.webp" width="880" alt="“Ada, sunumu aç ve üçüncü slayta geç” deniyor; ekranın kenarları renkleniyor, Ada kendi imleciyle sunumu açıp üçüncü slayta geçiyor">

<br><sub>“Ada, sunumu aç ve üçüncü slayta geç.”</sub>

</div>

<br>

> **SESIsland mı, Ada mı?** İkisi aynı şey. Uygulamanın adı **Ada**, deponun adı **SESIsland**. Kurulum dosyası, menüler ve ayarlar hep "Ada" der.

> [!IMPORTANT]
> **Sesli asistan 0.11 ile geliyor ve henüz yayınlanmadı.** Yukarıdaki düğme şimdilik 0.7.6'yı indirir; onda ada ve sekmeler var, sesli asistan yok. Hemen denemek istersen [kaynak koddan çalıştırabilirsin](#geliştirme).

<table>
<tr>
<td width="33%" valign="top"><h3>🎙️ Söyle, yapsın</h3>Uygulama açar, sesi kısar, yazı yazar, ekranda tıklar. Hazır komutlar hemen, gerisi Claude ile.</td>
<td width="33%" valign="top"><h3>📞 Yerine konuşsun</h3>WhatsApp, Discord ya da Zoom görüşmesinde senin adına konuşur, bitince ne konuşulduğunu anlatır.</td>
<td width="33%" valign="top"><h3>🌱 Seni öğrensin</h3>Sık söylediklerini hazır komuta çevirir, isteklerini hatırlar, kullandıkça hızlanır.</td>
</tr>
</table>

<details>
<summary><b>İçindekiler</b></summary>

- **Sesli asistan:** [Ne diyebilirsin?](#ne-diyebilirsin) · [Başlangıç](#başlangıç) · [Ekranını kullanır](#️-ekranını-kullanır) · [Benim yerime konuş](#-benim-yerime-konuş) · [Kendini geliştirir](#-kendini-geliştirir) · [Telefondan](#-telefondan) · [Nasıl çalışıyor?](#nasıl-çalışıyor)
- **Ada:** [Ada nedir?](#ada-nedir) · [Neler yapıyor?](#neler-yapıyor) · [Gereksinimler](#gereksinimler) · [Kurulum](#kurulum) · [Komut çubuğu](#️-komut-çubuğu)
- **Sekmeler:** [Claude](#-claude) · [Müzik](#-müzik) · [Odak](#️-odak) · [Ders](#-ders) · [Araçlar](#-araçlar) · [Seri port](#-seri-port) · [Sistem](#-sistem) · [Raf](#️-raf) · [Küçük dokunuşlar](#-küçük-dokunuşlar)
- [Eklentiler](#-eklentiler) · [Kısayollar](#kısayollar) · [Sorun giderme](#sorun-giderme) · [Gizlilik](#gizlilik) · [Geliştirme](#geliştirme) · [Teşekkürler](#teşekkürler)

</details>

<br>

# 🎙️ Sesli asistan

`Ctrl` `Alt` `S`'ye bir kez bas, sonra konuş. Söylediklerin adada anında yazıya dönüşür, ekranın kenarları sesine göre parlar. Kapatana kadar dinler; tuşa basılı tutman gerekmez.

## Ne diyebilirsin?

| | Örnek |
|---|---|
| **Uygulama ve pencere** | “Chrome'u aç” · “Bunu kapat” · “Masaüstünü göster” |
| **Ses, müzik, ekran** | “Sesi 30 yap” · “Sonraki şarkı” · “Tarkan çal” · “Parlaklığı azalt” |
| **Hatırlatma** | “10 dakika sonra çayı hatırlat” · “7 buçuğa alarm kur” |
| **Seçili metin** | “Bunu İngilizceye çevir” · “Bunu kısalt” · “Bunu resmi yap” · “Bu ne demek?” |
| **Yazdırma** | “Dikteyi başlat” · “Buraya hocaya gecikeceğimi anlatan kısa bir mail yaz” |
| **Ekranda iş** | “Sunumu aç ve üçüncü slayta geç” · “Kaydet düğmesine tıkla” |
| **Ders ve gün** | “Derse başlıyorum” · “Günümü özetle” |
| **Kod ve kart** | “Projede şu hatayı düzelt” · “Kodu ESP32'ye yükle” |
| **Geri alma** | “Geri al” · “Öyle değil, Chrome'u aç demek istedim” |

Ne diyeceğini bilemezsen **“Ne diyebilirim?”** de; öndeki programa göre örnek verir.

## Başlangıç

Yaklaşık beş dakika sürer.

1. **Ada'yı kur ve aç.** Windows 10 ya da 11 yeterli.
2. **`Ctrl` `Alt` `S`'ye bas.** Tanıtım turu açılır, mikrofonunu seçtirir.
3. **Ücretsiz bir [Deepgram](https://console.deepgram.com/) anahtarı al ve tura yapıştır.** Konuşmanı yazıya çeviren hizmet budur; yeni hesaplara başlangıç kredisi verir.
4. **[Claude Code](https://docs.claude.com/en/docs/claude-code/overview)'u kur ve kendi Claude hesabınla giriş yap.** Düşünmesi gereken işler senin hesabınla yapılır.
5. **“Ada, saat kaç?”** de.

| Neyi kullanmak istiyorsun? | Ne gerekiyor? |
|---|---|
| Hazır komutlar: uygulama, ses, müzik, hatırlatma, dikte | Deepgram anahtarı |
| Serbest istekler, ekran kullanma, metin işleri | + Claude Code ve ücretli bir Claude planı |
| Benim yerime konuş | + [VB-CABLE](https://vb-audio.com/Cable/) (ücretsiz sanal mikrofon) |
| Telefondan komut | + [Tailscale](https://tailscale.com/) |

> Asistan Türkçe konuşur. Görüşmelerde İngilizce de konuşabilir.

## 🖱️ Ekranını kullanır

Hazır bir komut yetmezse Claude devreye girer: öndeki programın düğmelerini okur, tıklar, yazar. Ne yaptığını **Ada'nın kendi renkli imlecinde** görürsün; senin faren yerine döner.

- Ekranını ancak sen izin verirsen görür.
- Silme, gönderme, ödeme ve bilgisayarı kapatmadan önce sana sorar.
- Şifre alanına yazmaz.
- “Dur” deyince durur.

## 📞 Benim yerime konuş

> “Benim yerime Ahmet'le konuş, raporu ne zaman teslim edeceğini sor.”

Sonra Ahmet'i ara. Ada karşıdaki açıp konuşunca başlar, söylediklerine göre sohbeti kendisi yürütür. Sen de dinlersin, istersen araya girer ya da Ada'ya gizlice not fısıldarsın. Arama kapanınca rapor gelir.

<p align="center"><img src="docs/asistan-gorusme.png" width="880" alt="Solda Ada'nın Ahmet'le süren görüşmesi, sağda görüşme bitince çıkan rapor: özet, senden beklenen, öğrenilenler, açık kalan"></p>

- **Kendini gizlemez.** Her görüşmenin başında yapay zekâ asistanı olduğunu ve konuşmanın yazıya döküldüğünü söyler. Bu kapatılamaz.
- **Senin adına söz vermemesi istenmiştir.** Ödeme, anlaşma ve randevuyu sana bırakır; şifre ve kart bilgisi konuşmaz.
- **Kaydı sende kalır.** Her görüşme `Belgeler\Ada Görüşmeleri` klasörüne okunur bir metin dosyası olarak yazılır.
- **Mikrofon ayarı istemez.** Görüşme boyunca doğru mikrofonu kendisi verir, bitince seninkini geri getirir.

VB-CABLE kurmadan **“Prova yapalım”** diyerek karşıdaki kişi rolünde deneyebilirsin.

## 🌱 Kendini geliştirir

<p align="center"><img src="docs/asistan-ogrenme.png" width="880" alt="Ayarlar'da Ada'nın hazır komuta çevirdiği cümleler ve hep hatırladığı istekler"></p>

- **Başka sözlerle de anlar:** “WhatsApp'a gir” için öğrendiği yolu “WhatsApp'ı açsana” deyince de kullanır.
- **Hızlanır:** günde bir kez, bilgisayar boştayken son komutlarına bakar ve sık söylediklerini hazır komuta çevirir.
- **Hatırlar:** “Bundan sonra kısa cevap ver” · “Ahmet'le daha samimi konuş”.
- **Kontrol sende:** “Neler öğrendin?” ile görürsün, “öyle değil” ile geri alırsın. Silme, gönderme ve ödeme hiçbir zaman hazır komut olmaz.

## 📱 Telefondan

Telefonunu bir kez eşleştir, başka bir odadan komut ver, bilgisayarının ekranını canlı gör, iş bitince bildirim al. Bağlantı [Tailscale](https://tailscale.com/) ile yalnızca kendi cihazların arasında kurulur.

## Ne zaman dinlemez?

- Sen ya da Ada bir görüşmedeyken mikrofonu bırakır, bitince yeniden dinler.
- Müzik ya da video çalarken yalnızca “Ada” dediğin cümleleri dikkate alır.
- “Dinlemeyi bırak” deyince ya da `Ctrl` `Alt` `S` ile tamamen kapanır.

## Nasıl çalışıyor?

```mermaid
flowchart LR
    A["🎙️ Sen<br/>konuşursun"] --> B["Deepgram<br/>sesi yazıya çevirir"]
    B --> C{"Ada<br/>hazır komut mu?"}
    C -- "Evet" --> D["⚡ Bilgisayarında<br/>hemen yapılır"]
    C -- "Hayır" --> E["🧠 Claude Code<br/>kendi hesabınla"]
    E --> F["🖱️ Ada'nın imleci<br/>ekranda yapar"]
    D --> G["🌱 Öğrenir"]
    F --> G
    G -. "bir dahaki sefere hazır komut" .-> C
```

Ada'nın kendi sunucusu yok. Sesin yalnızca konuşurken Deepgram'a, düşünülecek işler kendi Claude hesabına gider. Ayrıntılar: [Gizlilik](#gizlilik).

<br>

# 🏝️ Ada

<p align="center"><img src="docs/ada.gif" width="820" alt="Ada: müzik hapı panele dönüşüyor"></p>

## Ada nedir?

Ada, ekranının üst ortasında duran ince bir şerittir. Bir şey olmadığında küçük bir deniz feneri olarak bekler. Claude çalışırken ne yaptığını, müzik çalarken şarkıyı, Pomodoro'dayken kalan süreyi gösterir. Üzerine gelince yana doğru açılır; uzaklaşınca yine küçülür.

<p align="center"><img src="docs/pills.png" width="900" alt="Ada'nın toplanmış halleri: bekleme, Claude çalışıyor, müzik, Pomodoro, ders hatırlatması"></p>

## Neler yapıyor?

| | Sekme | Bir satırda |
|---|---|---|
| 🎙️ | [Sesli asistan](#️-sesli-asistan) | `Ctrl` `Alt` `S`: konuşarak kullan, ekranda iş yaptır, yerine konuştur |
| ⌨️ | [Komut çubuğu](#️-komut-çubuğu) | `Ctrl` `Alt` `Boşluk`: uygulama aç, hesap yap, sayaç/alarm kur, şarkı çal, not al, ayar değiştir |
| 🤖 | [Claude](#-claude) | Claude Code / Desktop'ı takip et, izinleri onayla, soruları yanıtla, iş bitince adadan devam ettir |
| 🎵 | [Müzik](#-müzik) | Spotify, YouTube Music ve Windows'ta çalan her şey: kontrol, arama, playliste ekleme, senkronize sözler, canlı ses çubukları |
| ⏱️ | [Odak](#️-odak) | Pomodoro, kronometre, sayaç ve alarmlar, odakta bildirimleri susturma, günlük ve haftalık özet |
| 📚 | [Ders](#-ders) | Ders programı, sınav geri sayımı, Google Takvim etkinlikleri ve tek tıkla toplantıya katılma |
| 🧮 | [Araçlar](#-araçlar) | Mühendislik hesap makinesi, direnç renk kodu, birim çevirici, not, pano geçmişi |
| 🔌 | [Seri port](#-seri-port) | ESP32 / Arduino çıktısı, PASS/FAIL renkleri, canlı grafik, CSV |
| 📊 | [Sistem](#-sistem) | Hava durumu, işlemci, bellek, NVIDIA GPU, pil |
| 🗂️ | [Raf](#️-raf) | Dosyaları adaya bırak, sonra istediğin yere sürükle |
| 🧩 | [Eklentiler](#-eklentiler) | Adaya kendi sekmeni ekle |

## Gereksinimler

| | |
|---|---|
| **İşletim sistemi** | Windows 10 ya da 11, 64 bit |
| **Claude** | [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) (terminal) ve/veya Claude Desktop. Claude sekmesi ikisinden birini ister; diğer sekmeler Claude olmadan da çalışır |
| **Spotify** *(isteğe bağlı)* | Adadan kontrol için Spotify'ın kuralları gereği **Premium** hesap ve bir kerelik ücretsiz Client ID (Ayarlar'da 5 adım). Premium yoksa Spotify uygulaması yine **Her uygulamanın müziği** üzerinden adada görünür |
| **Sesli asistan** *(isteğe bağlı)* | Mikrofon ve ücretsiz bir Deepgram anahtarı; serbest istekler için Claude Code. Bkz. [Başlangıç](#başlangıç) |
| **YouTube Music** *(isteğe bağlı)* | Ücretsiz ve açık kaynak [YouTube Music Desktop App](https://ytmdesktop.app/). Google'ın kendi uygulaması değildir |
| **Ekran kartı bilgisi** *(isteğe bağlı)* | NVIDIA kart ve sürücüsü (`nvidia-smi`) |

Ada'nın kendi sunucusu ya da hesabı yoktur. İsteğe bağlı bölümler dışında ek bir program kurman gerekmez.

<br>

## Kurulum

1. Yukarıdaki **Windows için indir** düğmesine bas ve `Ada-Setup.exe`'yi çalıştır.
2. Kurulum dosyası imzalı olmadığı için Windows SmartScreen uyarı verebilir: **Ek bilgi → Yine de çalıştır**.
3. İlk açılışta Ada, Claude Code hook'larını `~/.claude/settings.json`'a ekler (eski dosya tarihli bir yedekle saklanır). Claude Code'da yeni bir oturum başlat.
4. **Müzik hesabın** için Ayarlar → Müzik'teki adımları izle: Spotify ya da YouTube Music, bir kere ve birkaç dakika.
5. **Sesli asistan** için `Ctrl` `Alt` `S`'ye bas; tanıtım turu gerisini gösterir.

Yeni sürümler çıktığında Ada adada haber verir.

## ⌨️ Komut çubuğu

Her yerden `Ctrl` `Alt` `Boşluk`'a bas; ada bir arama kutusuna dönüşür. Ok tuşlarıyla seç, `Enter` ile çalıştır, `Esc` ile kapat.

- **Uygulama aç:** adının birkaç harfini yaz (`vsc` → Visual Studio Code).
- **Hesap ve çevirme:** `12*4.7k`, `1k||2.2k`, `20dBm`, `22AWG`; sonuç `Enter` ile kopyalanır.
- **Sayaç ve alarm:** `15 dk çay`, `1 sa 30 dk`, `7:30 kalk`.
- **Şarkı:** `çal gece yolculuğu` → Spotify'da arar, seçtiğini çalar.
- **Not:** `not laboratuvar raporunu yükle` → Araçlar'daki nota tarih ve saatle eklenir.
- **Web:** `g esp32 pinout` → Google'da arar.
- **Ayarlar ve sekmeler:** `tema`, `ses 40`, `renk seç`, `qr`, `pomodoro`, `raf`…

<p align="center"><img src="docs/palette.png" width="600" alt="Komut çubuğu"></p>

## 🤖 Claude

Claude Code ve Claude Desktop'ı adadan takip et. İzin isteklerini terminale ya da pencereye geçmeden onayla, seçenekli soruları tek tıkla yanıtla, iş bitince sesli haber al. Kullanım limitin de üstte görünür.

<p align="center">
  <img src="docs/perm.png" width="49%" alt="İzin kartı">
  <img src="docs/ask.png" width="40%" alt="Soru kartı">
</p>
<p align="center"><img src="docs/claude.png" width="820" alt="Claude oturumları ve kullanım limiti"></p>

**Adadan yanıt ver:** Claude Code bir işi bitirince kartta **Devam et**, **Test et**, **Açıkla**, **Commit at** düğmeleri ve bir yazı kutusu çıkar; yazdığın şey Claude'a iletilir, terminale dönmeden çalışmaya devam eder. Aynı anda birkaç oturum çalışıyorsa toplanmış ada hepsini yan yana gösterir; oturum listesinde her birinin son mesajı okunur.

<p align="center"><img src="docs/reply.png" width="480" alt="İş bitince adadan hızlı yanıt"></p>

Claude Desktop'ta da aynı kart çıkar; yazdığın yanıt Desktop penceresine yazılıp gönderilir.

**Kullanım:** Claude sekmesinde **Kullanım**'a geçince son 7 günün günlük token kullanımı (bu bilgisayardaki Claude Code kayıtlarından), haftalık limitin nasıl dolduğu ve en çok çalıştığın projeler görünür.

<p align="center"><img src="docs/usage.png" width="820" alt="Günlük token ve haftalık limit grafiği"></p>

## 🎵 Müzik

Spotify'ı adadan yönet: kapak, ilerleme, oynat/duraklat, karıştır, tekrar, beğen, **çalan şarkıyı playliste ekle**, **ara ve çal**, cihaz değiştir. Şarkıyla birlikte kayan senkronize sözler ve isteğe bağlı Türkçe çeviri. Spotify kapalıysa Ada açar, sonra çalar. Ses sürgüsü bilgisayarın genel sesidir.

<p align="center"><img src="docs/music.png" width="820" alt="Müzik paneli ve senkronize sözler"></p>
<p align="center"><img src="docs/music-search.png" width="820" alt="Spotify'da arama"></p>

**YouTube Music:** Google bunun için bir yol sunmadığından Ada, açık kaynak [YouTube Music Desktop App](https://ytmdesktop.app/) ile konuşur. Çalan şarkı, listeler, beğenme ve sözler adada. Bağlamak için:

1. Uygulamayı kur ve YouTube Music hesabınla gir.
2. Dişli → **Integrations** → **Companion server** ve **Enable companion authorization**'ı aç.
3. Ada'da Ayarlar → Müzik → YouTube Music → **Bağlan**'a bas, açılan pencerede kod aynıysa **Allow** de.

“Ada, Tarkan çal” demek için ayrıca ücretsiz bir YouTube arama anahtarı eklersin; tarifi aynı sayfada.

**Her uygulamanın müziği:** YouTube (tarayıcıda), VLC, Medya Oynatıcı ya da API'siz Spotify uygulaması… Windows'un medya kontrolüne düşen her şey adada görünür ve oradan yönetilir; sözler de gelir. Birden fazla kaynak varsa **Kaynaklar**'dan seçersin. Çubuklar bilgisayardan çıkan gerçek sese göre oynar, ada albüm kapağının rengini alır.

<p align="center"><img src="docs/music-media.png" width="820" alt="YouTube'da çalan şarkı, canlı ses çubukları ve albüm rengi"></p>

## ⏱️ Odak

Pomodoro halkası, hazır süreler (25/5, 50/10, 15/3), odak başlayınca müzik, molada duraklatma, odak sırasında bildirimleri susturma. Bugünün ve son 7 günün özeti.

<p align="center"><img src="docs/focus.png" width="820" alt="Pomodoro ve günlük özet"></p>

**Kronometre:** Odak sekmesinde Pomodoro yerine Kronometre'ye geçersen süre sıfırdan saymaya başlar. Tur alabilir, duraklatıp sıfırlayabilirsin; geçen süre bugünkü odak süresine eklenir. Ada gizliyken de saymaya devam eder.

<p align="center"><img src="docs/stopwatch.png" width="820" alt="Kronometre ve turlar"></p>

**Sayaç ve alarm:** **Sayaç**'a geçip hazır sürelerden birine bas ya da `15 dk çay`, `7:30` yaz. Birkaç sayaç aynı anda çalışabilir; duraklat, +1 dk ekle. Süre dolunca ada çalar (ses kapalı olsa bile) ve **5 dk ertele** sunar. Ada kapalıyken dolan alarmlar, açılınca çalar.

<p align="center"><img src="docs/timers.png" width="820" alt="Sayaçlar ve alarmlar"></p>

## 📚 Ders

Bugünkü dersler (şimdi / sıradaki), sınavlara kalan gün ve dersten birkaç dakika önce hatırlatma. **Google Takvim**'ini (iCal adresiyle) bağlarsan etkinlikler derslerle aynı listede görünür, başlamadan önce ada haber verir; Meet / Zoom / Teams linki varsa **Katıl**'a basman yeter.

<p align="center"><img src="docs/ders.png" width="820" alt="Ders programı ve sınavlar"></p>

## 🧮 Araçlar

Mühendislik hesap makinesi (`4.7k*2`, `1k||2.2k`, `12V/220`, `1/(2pi*50Hz*100nF)`), hızlı not ve pano geçmişi. Pano geçmişi diske yazılmaz.

- **Direnç renk kodu:** bantlara tıklayıp renk seç ya da değeri yaz (`4k7`, `220`, `1M`); 4 ve 5 bant, en yakın E24 değeri.
- **Renk seçici** (`Ctrl` `Alt` `C`): ekran donar, büyüteçle istediğin pikselin rengini al; HEX panoya kopyalanır, RGB / HSL de bir tıkla.
- **QR kod:** panodaki linki ya da metni QR koda çevir; resmi kopyala ya da masaüstüne kaydet.
- **Çevir:** `20dBm` → 100 mW, `22AWG` → çap/kesit/direnç, `1kHz` → periyot, `100nF` → kondansatör kodu (104), `10mil` → mm, `25C` → °F, ve E12/E24/E96 en yakın değerler.

<p align="center"><img src="docs/tools.png" width="820" alt="Hesap makinesi, not ve pano"></p>
<p align="center"><img src="docs/resistor.png" width="820" alt="Direnç renk kodu"></p>

## 🔌 Seri port

ESP32 / Arduino çıktısını adada oku. `PASS` geçen satırlar yeşil, `FAIL` geçenler kırmızı; satırlardaki sayılar (`temp:41.2`) canlı grafiğe dönüşür. Grafiği dondurabilir, son 120/300/600 ölçümü seçebilir, fareyle üstünde gezip değer okuyabilir, serileri gizleyebilir ve **CSV** olarak masaüstüne kaydedebilirsin. Sürücü ya da ek modül gerekmez.

<p align="center"><img src="docs/serial.png" width="820" alt="Seri port grafiği"></p>

## 📊 Sistem

Hava durumu (şu an ve 3 gün), işlemci, bellek, NVIDIA ekran kartı sıcaklığı ve yükü, pil, açık kalma süresi. Şehrini Ayarlar → Hava durumu'ndan bir kere seç; sıcaklık fenerin yanında da görünür, yağmurda fenerin üstüne yağmur, karda kar yağar.

<p align="center"><img src="docs/system.png" width="820" alt="Sistem durumu"></p>

## 🗂️ Raf

Dosyaları adanın üstüne sürükleyip bırak; Ada onları rafta tutar. Sonra buradan istediğin klasöre, tarayıcıdaki yükleme kutusuna ya da bir mesaja sürüklersin. Çift tıkla aç, tek tek ya da hepsini birden sürükle. Dosyalar kopyalanmaz, Ada sadece yerlerini hatırlar.

<p align="center"><img src="docs/shelf.png" width="820" alt="Dosya rafı"></p>

## ✨ Küçük dokunuşlar

- **Kamera / mikrofon noktası:** bir uygulama kamerayı kullanırken yeşil, mikrofonu kullanırken turuncu nokta yanar (üstüne gelince hangi uygulama olduğu yazar).
- **Cihazlar:** Bluetooth kulaklık, fare, klavye, oyun kolu, telefon ya da USB bellek bağlanınca toplanmış adada adı ve pili varsa şarj göstergesi görünür. Bir cihazın ya da bilgisayarın pili seçtiğin seviyenin altına düşünce (Ayarlar → Görünüm) uyarı verir.
- **Olay animasyonları:** iş bitince ışık halkası ve parlama, Pomodoro bitince konfeti, izin beklerken amber nabız.
- **Tema:** gece mavisi, tamamen siyah, açık ya da Windows'un açık/koyu moduna göre; 7 vurgu rengi ya da Windows'un kendi rengi, Kompakt / Normal / Büyük boyut. Ada duvar kâğıdının rengini hafifçe alır.
- **Canlı hareketler:** ada açılırken bir damla gibi esner, imleç yaklaşınca öne eğilir, rakamlar kayarak değişir, sekmeler arasında içerik kayar. Claude çalışırken kenarında dönen bir ışık olur.
- **Claude ve müzik birlikte:** Claude çalışırken çalan şarkı da toplanmış adanın sağında küçük kapağıyla görünür.
- **Fener:** gece yıldızlar ve ay, sabah güneş doğar, sınavdan önceki gün terler, uyurken "z" çıkarır; yağmurda, karda, fırtınada hava da fenerde. Uzun süre çalışınca esner, Pomodoro'da odaklanır, izin isterken ışığını sana çevirir. Kışın çatısında kar, baharda çiçek, sonbaharda yaprak; yılbaşında, doğum gününde ve bayramlarda süslenir.
- **Sabah selamı:** günün ilk açılışında adını, havayı, dersleri ve etkinlikleri söyler.
- **Ses paketleri:** Klasik, Yumuşak, Mekanik klavye, 8-bit.
- **Birden fazla ekran:** Ayarlar → Ekran → **İmlecin olduğu ekran** seçeneğiyle ada farenin olduğu ekrana geçer.
- **Tek tıkla güncelleme:** yeni sürüm çıkınca adada kart belirir; **Güncelle**'ye basınca Ada indirir, doğrular, kurar ve yeniden açılır.

## 🧩 Eklentiler

Ada'ya kendi sekmeni ekleyebilirsin: bir klasör, bir `plugin.json` ve `Ada.tab({...})` çağıran tek bir JavaScript dosyası yeterli. Eklentiler sen Ayarlar → Eklentiler'den açana kadar çalışmaz. Örnek olarak bir **Döviz** eklentisi (dolar, euro, sterlin ve çevirici) tek tıkla kurulur.

Nasıl yazılacağı: [`PLUGINS.md`](PLUGINS.md).

<br>

## Kısayollar

| Kısayol | |
|---|---|
| `Ctrl` `Alt` `S` | Sesli asistanı aç / kapat |
| `Ctrl` `Alt` `Boşluk` | Komut çubuğu |
| `Ctrl` `Alt` `Enter` | Müzik: oynat / duraklat |
| `Ctrl` `Alt` `→` / `←` | Sonraki / önceki şarkı |
| `Ctrl` `Alt` `↑` / `↓` | Bilgisayar sesi ±5 |
| `Ctrl` `Alt` `M` | Sesi kapat / aç |
| `Ctrl` `Alt` `Y` / `N` | Claude: izin ver / reddet |
| `Ctrl` `Alt` `P` | Pomodoro başlat / duraklat |
| `Ctrl` `Alt` `K` | Kronometre başlat / duraklat |
| `Ctrl` `Alt` `C` | Ekrandan renk seç |
| `Ctrl` `Alt` `A` | Adayı aç |

Fare adanın üstündeyken: **tekerlek** sesi değiştirir, **yana kaydırma** (ya da `Shift` + tekerlek) şarkı değiştirir.

## Sorun giderme

<details>
<summary><b>Sesli asistan beni duymuyor</b></summary>

1. Ayarlar → Sesli asistan → Mikrofon'da doğru mikrofonu seç, **Mikrofonu dene**'ye bas; çizgi oynamalı.
2. Windows Ayarlar → Gizlilik → Mikrofon'da masaüstü uygulamalarına izin ver.
3. Müzik çalıyorsa cümleye “Ada” ile başla.
4. WhatsApp, Discord ya da tarayıcı mikrofonu kullanıyorsa Ada bilerek susar. O sırada dinlesin istersen `Ctrl` `Alt` `S`'ye bas.

</details>

<details>
<summary><b>Görüşmede karşı taraf Ada'yı duymuyor</b></summary>

- VB-CABLE kurulu olmalı; kurduktan sonra bilgisayarı yeniden başlat.
- Görüşme programında mikrofon **Varsayılan** olsun. Olmazsa elle **CABLE Output** seç, görüşme bitince geri al.
- Önce “benim yerime konuş” de, Ada “Aramayı başlat” deyince ara.

</details>

<details>
<summary><b>YouTube Music bağlanmıyor</b></summary>

- **Enable companion authorization** 5 dakika sonra kendiliğinden kapanır; yeniden açıp hemen **Bağlan**'a bas.
- Açılan pencerede **Allow** için 30 saniyen var.
- Uygulama açık ve **Companion server** işaretli olmalı.

</details>

<details>
<summary><b>Claude izin isteyince adada kart çıkmıyor</b></summary>

1. Ada'yı açtıktan sonra Claude Code'da **yeni bir oturum** başlat; açık oturumlar eski ayarları kullanır.
2. Tepsi simgesine sağ tıkla: **Claude Code hook'larını kur** yazıyorsa bas (yazı *kaldır* ise kuruludur).
3. Ada'nın iki kopyası açık olmasın. "Port 47821 kullanımda" uyarısı görürsen tepsideki diğer Ada'yı kapat.
4. Tepsi → **Sorun giderme → Test bildirimi** ile adanın tepki verip vermediğine bak.
5. Claude Desktop için tepsideki **Claude Desktop sohbetini izle (deneysel)** açık olmalı.

</details>

<details>
<summary><b>Spotify bağlanmıyor</b></summary>

- Spotify geliştirici panelindeki **Redirect URI**, Ayarlar'da gösterilenle birebir aynı olmalı (`http://127.0.0.1:47822/callback`). `localhost` yazılırsa çalışmaz.
- Uygulamayı oluştururken **Web API** işaretlenmiş olmalı.
- "Bu kontrol için Spotify Premium gerekiyor" uyarısı Spotify'dan gelir: oynat/duraklat, atlama gibi kontroller Premium ister. Premium olmadan da şarkı **Her uygulamanın müziği** ile adada görünür.
- Çalan bir şey yoksa Spotify'da bir şarkı başlat; ada aktif cihazı öyle bulur.
- Ayarlar'da **Yeniden bağlan** tarayıcıda izni tazeler.

</details>

<details>
<summary><b>Windows SmartScreen "Windows bilgisayarınızı korudu" diyor</b></summary>

Kurulum dosyası henüz kod imzalı değil. **Ek bilgi → Yine de çalıştır**'a bas. Dosyanın bu depodan geldiğini Releases sayfasındaki adla karşılaştırarak doğrulayabilirsin.

</details>

<details>
<summary><b>Ada tam ekran oyunda / videoda kayboluyor</b></summary>

Bu bilerek böyle: tam ekran bir uygulama varken ada kenara çekilir, Claude izin beklerse yine görünür. Ayarlar'daki **Tam ekran uygulamalarda gizlen** ile kapatılabilir.

</details>

<details>
<summary><b>Tanı raporu: sorun bildirirken ne eklemeliyim?</b></summary>

Tepsi simgesine sağ tık → **Sorun giderme → Tanı raporu oluştur**. Masaüstüne `ada-tani.txt` yazılır; içinde sürüm, pencere durumu ve son olaylar vardır (şifre ya da Spotify anahtarı yoktur). Bu dosyayı [hata bildirimine](https://github.com/suleymannsahan/SESIsland/issues/new?template=hata.yml) ekle.

Claude Desktop'la ilgili sorunlarda aynı menüdeki **Desktop tanılama dosyası oluştur** (`ada-tanilama.txt`) de işe yarar.

</details>

## Gizlilik

- Ada'nın sunucusu yok, hesap istemez, kullanım verisi göndermez.
- **Sesli asistan** yalnızca sen açınca dinler. Konuşma duyulan anlardaki ses, yazıya çevrilmek için kendi anahtarınla Deepgram'a (seçersen yedek olarak Groq'a) gider. Ada ses kaydı saklamaz.
- **Serbest istekler** kendi Claude hesabına gider. Ekran kullanımına izin verdiysen öndeki pencerenin düğme adları ve gerektiğinde ekran görüntüsü de gider.
- **Görüşmelerde** bilgisayardan çıkan ses Deepgram'a, yazısı Claude'a gider; Ada'nın sesi Deepgram'da üretilir. Yazı ve rapor yalnızca bu bilgisayarda saklanır, istediğinde silersin.
- **Kendini geliştirme** açıksa asistana söylediğin son cümleler günde bir kez Claude hesabına gösterilir. Ayarlar'dan kapatılır.
- Deepgram, Spotify, YouTube Music ve YouTube arama anahtarları Windows'un şifreli deposunda saklanır.
- Claude hook'ları yalnızca bilgisayarının içinde (`127.0.0.1`) konuşur.
- Müzik hesaplarının şifresi Ada'ya hiç gelmez. YouTube Music bağlantısı yalnızca bilgisayarının içinde (`127.0.0.1`) kurulur.
- Kullanım limiti, Claude Code'un bu bilgisayara kaydettiği girişle yalnızca `api.anthropic.com`'a sorulur.
- Pano geçmişi diske yazılmaz.
- Ses çubukları için bilgisayarın sesi yalnızca anlık olarak ölçülür; kaydedilmez ya da gönderilmez.
- Takvim, verdiğin iCal adresinden doğrudan okunur; etkinlikler sadece bellekte tutulur.
- Token grafiği bu bilgisayardaki Claude Code kayıtlarından okunur; hiçbir yere gönderilmez.
- Renk seçicinin aldığı ekran görüntüsü kaydedilmez; seçim bitince silinir.
- Ağa çıkan diğer istekler: şarkı sözleri için `lrclib.net`, çeviri açıksa `mymemory.translated.net`, hava durumu için `open-meteo.com` (yalnızca seçtiğin şehrin konumu), YouTube araması için `googleapis.com`, güncelleme için `api.github.com` ve `github.com`.

## Geliştirme

```bash
git clone https://github.com/suleymannsahan/SESIsland.git
cd SESIsland
npm install
npm start          # geliştirme modunda çalıştır
npm test           # birim testleri (Linux / macOS'ta da çalışır)
npm run dist       # Windows kurulum dosyası + zip (Linux'ta Wine gerekir)
```

Her gönderide GitHub Actions testleri çalıştırır. Bir sürüm etiketi (`git tag v0.7.0 && git push origin v0.7.0`) kurulum dosyasını derler, Releases'e ekler ve sürüm notlarını [`CHANGELOG.md`](CHANGELOG.md)'den doldurur. Katkı için: [`CONTRIBUTING.md`](CONTRIBUTING.md).

<details>
<summary>Proje yapısı</summary>

```
src/main.js              ana süreç: pencere, tepsi, kısayollar, modüller
src/preload.js           arayüz ile ana süreç arasındaki köprü
src/server.js            Claude Code hook sunucusu (127.0.0.1:47821)
src/hooks.js             ~/.claude/settings.json kurulumu
src/describe.js          araç çağrılarını kısa Türkçe etiketlere çevirir
src/desktop-watcher.js   Claude Desktop izleyici (UI Automation)
src/usage.js             Claude kullanım limiti (5 saatlik / haftalık)
src/voice.js             sesli asistanın Claude'u   src/voice-intents.js   hazır Türkçe komutlar
src/live-stt.js          canlı ses tanıma (Deepgram)
src/voice-grow.js        kendini geliştirme, kalıcı istekler   src/voice-memory.js   kısayollar, öğrenilenler
src/voice-risk.js        önce sorulması gereken adımlar
src/screen-mcp.js        Claude'un ekranı görmesi ve kullanması
src/call.js              benim yerime konuş: sohbet, ses, rapor   src/call/   görüşme penceresi
src/aura/                ekran kenarı ışığı ve Ada'nın imleci   src/welcome/   tanıtım turu
src/phone.js             telefondan komut (Tailscale)
src/spotify.js           Spotify Web API (PKCE)   src/ytmusic.js   YouTube Music Desktop App
src/media.js             Windows medya oturumları (YouTube, VLC, Medya Oynatıcı…)
src/lyrics.js            LRCLIB sözleri + çeviri
src/volume.js            Windows ana ses
src/pomodoro.js          Pomodoro      src/stopwatch.js  kronometre
src/stats.js             günlük özet   src/store.js      küçük JSON deposu
src/calendar.js          Google Takvim (iCal) ve tekrarlayan etkinlikler
src/clip.js              pano geçmişi (yalnızca bellekte)
src/shelf.js             dosya rafı
src/serial.js            seri port izleyici
src/system.js            işlemci, bellek, NVIDIA GPU
src/winctl.js            tam ekran algılama, pencereyi öne getirme
src/updater.js           GitHub Releases'ten sürüm kontrolü, indirip kurma
src/timers.js            sayaçlar ve alarmlar   src/apps.js  Başlat menüsü uygulamaları
src/weather.js           hava durumu (Open-Meteo)
src/tokens.js            Claude Code günlük token sayımı
src/plugins.js           eklentiler (ada-plugin://)   src/plugins-example/  Döviz eklentisi
src/wallpaper.js         duvar kâğıdının adanın altındaki rengi
src/picker/              renk seçici penceresi
src/renderer/            ada arayüzü: core.js + tab-*.js, palette.js (komut çubuğu),
                         viz.js (ses çubukları), devices.js, extras.js (renk, QR),
                         calc.js, electronics.js, timeparse.js, sounds.js (ses paketleri), ayarlar
scripts/*.ps1            Windows yardımcıları: UI Automation, medya, ses, seri port,
                         kamera/mikrofon (privacy), Bluetooth pil, pencere
test/                    birim testleri (node --test)
```
</details>

## Teşekkürler

- [twocode.nl](https://twocode.nl) — ilham için.
- [Deepgram](https://deepgram.com) — canlı ses tanıma ve Ada'nın görüşmelerdeki sesi.
- [YouTube Music Desktop App](https://github.com/ytmdesktop/ytmdesktop) ve [VB-CABLE](https://vb-audio.com/Cable/).
- [LRCLIB](https://lrclib.net) — ücretsiz, topluluk tarafından tutulan senkronize şarkı sözleri.
- [MyMemory](https://mymemory.translated.net) — söz çevirisi.
- [Electron](https://www.electronjs.org) ve [electron-builder](https://www.electron.build).

<br>

<div align="center">

MIT · Süleyman Emre Şahan

<sub>Görsellerdeki kişiler, görüşmeler, şarkılar, projeler ve dersler örnektir.</sub>

</div>
