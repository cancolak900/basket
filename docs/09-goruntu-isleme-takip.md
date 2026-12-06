# Görüntü İşleme — Yapılacaklar

> Ayrıntılı tasarım: [06-goruntu-isleme-ve-skorlama.md](06-goruntu-isleme-ve-skorlama.md). Bu dosya yalnızca ilerleme takibi içindir.
> İlke: önce hazır araç ve model kullan; yeterli değilse kendimiz yaz/eğit.


> **Model dosyaları depoda yok.** `assets/models/` git dışında (boyut + AGPL lisansı). Yeni bir kopyada `/dev/vision` için modelleri `assets/models/ios` ve `assets/models/android` altına elle koy; dosya adları `src/features/vision/model-table*.ts` içinde.

## Aşama 0 — Çalışan prototip (hazır araçlarla)

- [x] ~~1. Kamera ve model paketlerini kur (VisionCamera v5, ExecuTorch)~~
- [x] ~~2. Telefona yeni geliştirme derlemesi (iOS 17)~~
- [x] ~~3. Test ekranı `/dev/vision`: canlı kamera + kare başına işleme, fps~~ (iPhone 13, YOLO26n-384: 12 fps)
- [x] ~~4. Hazır COCO modeliyle kişi ve top tespiti, kutuları ekrana çiz~~
- [ ] 5. *(kodlandı)* Çemberi ekrana dokunarak işaretle (kalibrasyon gelene kadar geçici)
- [ ] 6. *(kodlandı, sentetik testte doğru)* Basit basket/ıska kararı: top çemberin üstünde → içinden geçti → altında
- [ ] 7. Telefonda test: ekranda oynayan basket videosu, sonra sahada

## Aşama 1 — Doğruluğu artırma (test sonucuna göre)

> **8–16. adımlar ayrı projede, diğer bilgisayarda geliştiriliyor** (görüntü işleme motoru: modeller + karar kodu). Brif: masaüstü `basket-model-brief.md`. Bu depoda yalnızca teslim edilen motoru uygulamaya bağlama işi kalır (17).

> Test (2026-12-01): COCO Nano modeli topu yakında buluyor; uzakta kaçırıyor, bazen başka sınıf sanıyor (ör. sandviç).

- [x] ~~7a. Modelleri uygulamaya göm (ağ huggingface.co'yu engelliyordu)~~
- [ ] 7b. Büyük hazır modelleri dene: YOLO26 Small/Medium 640 — uzak top + fps karşılaştırması
- [ ] 8. Top tespitini çember/top çevresindeki kırpıntıda yap (uzak, küçük top için)
- [ ] 9. Top takibi: Kalman + parabol, kayıp kareleri doldur
- [ ] 10. **Özel modeller**: top, çember, panya, file, oyuncu, çizgiler, ayak; uzak top; atış türü (şut/turnike/smaç)
- [ ] 11. Kayıtlı videodan aynı motoru çalıştırma (replay) — test için

## Aşama 2 — Oyun kuralları (motor projesinde; kural + model)

- [ ] 12. Saha kalibrasyonu: 4 nokta + çizgiye oturtma (çizgiler bir kez bulunur, sabit kalır)
- [ ] 13. Şut atıldı mı: top elden çıkıp potaya yükseliyor (iz kuralı)
- [ ] 14. Atış türü: şut / turnike / smaç / serbest atış / dokundurma
- [ ] 15. Girdi mi: durum makinesi (6) + gerekirse çember çevresi sınıflandırıcı
- [ ] 16. Ayak noktası: hazır poz modeli → bölge ve çizgiye basma kararı
- [ ] 17. Sahte oyun motoru (`use-mock-game`) yerine gerçek şut olayları

## Aşama 3 — Yayın öncesi

- [ ] 18. Lisans uygun (Apache/MIT) modele geçiş — YOLO ağırlıkları AGPL; modeller uygulamaya gömülü kalır
- [ ] 19. Telemetri + hile önleme (cihaz doğrulama, sunucuda yeniden skor)
- [ ] 20. Android cihaz testi ve cihaz kademeleri
