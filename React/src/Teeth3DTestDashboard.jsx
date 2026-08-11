import React, { useState } from 'react';

// Backend Karargah Adresi
const BASE_API_URL = "https://localhost:7160/api/video"; 

export default function Teeth3DTestDashboard() {
  // Operasyonel Durum Hafızası
  const [videoFile, setVideoFile] = useState(null);
  const [loadingStep, setLoadingStep] = useState(null); 
  const [statusLogs, setStatusLogs] = useState(["[SİSTEM] Karargah hazır, ateş emri bekleniyor..."]);

  // Aşamalardan dönen lojistik veriler
  const [savedVideoName, setSavedVideoName] = useState(""); 
  const [picturesFolder, setPicturesFolder] = useState("");   
  const [segmentedFolder, setSegmentedFolder] = useState(""); 

  // =========================================================
  // DİNAMİK HEDEF NOKTA HAFIZASI (YENİ EKLEMELER)
  // =========================================================
  const [points, setPoints] = useState([]); // [[x, y], [x, y]...] formatında tutar
  const [firstFrameUrl, setFirstFrameUrl] = useState(""); // Ekranda gösterilecek 00000.jpg URL'si

  // Günlüğe Rapor Yazma Fonksiyonu
  const addLog = (message) => {
    setStatusLogs(prev => [`[${new Date().toLocaleTimeString()}] ${message}`, ...prev]);
  };

  // Görsel Üzerinde Tıklama ile Nokta Belirleme Operasyonu
  const handleImageClick = (e) => {
    // Tıklanan görselin fiziksel sınırlarını alıyoruz
    const rect = e.target.getBoundingClientRect();
    
    // Görselin ekrandaki boyutuna göre değil, orijinal çözünürlüğüne (Örn: 1080x1920) göre 
    // oranlama yaparak gerçek piksel koordinatlarını hesaplıyoruz.
    const xRatio = e.target.naturalWidth / rect.width;
    const yRatio = e.target.naturalHeight / rect.height;

    const x = Math.round((e.clientX - rect.left) * xRatio);
    const y = Math.round((e.clientY - rect.top) * yRatio);

    // Yeni noktayı cephaneliğe ekle
    const newPoints = [...points, [x, y]];
    setPoints(newPoints);
    addLog(`🎯 Hedef Nokta Eklendi -> X: ${x}, Y: ${y} (Toplam: ${newPoints.length} Nokta)`);
  };

  // Noktaları Sıfırlama
  const clearPoints = () => {
    setPoints([]);
    addLog("[BİLGİ] Tüm hedef noktalar temizlendi.");
  };

  // =========================================================
  // ADIM 1: VİDEO YÜKLEME OPERASYONU
  // =========================================================
  const handleVideoUpload = async () => {
    if (!videoFile) return alert("Mühimmat seçilmedi! Lütfen bir video seçin.");
    
    setLoadingStep(1);
    addLog("Adım 1: Video sunucuya yükleniyor...");

    const formData = new FormData();
    formData.append("file", videoFile);

    try {
      const response = await fetch(`${BASE_API_URL}/upload-video`, {
        method: "POST",
        body: formData 
      });

      const data = await response.json();
      if (data.success) {
        const fileName = data.fileName || (data.savedPath ? data.savedPath.split('\\').pop().split('/').pop() : videoFile.name);
        setSavedVideoName(fileName);
        addLog(`✓ Adım 1 Başarılı: Video kaydedildi. Dosya adı: ${fileName}`);
      } else {
        addLog(`✗ Adım 1 Başarısız: ${data.message}`);
      }
    } catch (error) {
      addLog(`!!! Adım 1 Hatası: Karargahla iletişim koptu (${error.message})`);
    } finally {
      setLoadingStep(null);
    }
  };

  // =========================================================
  // ADIM 2: VİDEO PARÇALAMA (PYTHON TRİGGER)
  // =========================================================
  const handleExtractFrames = async () => {
    setLoadingStep(2);
    addLog("Adım 2: Video karelere (60 Fotoğraf) bölünüyor...");
    setPoints([]); // Eski noktalardan temizle

    try {
      const response = await fetch(`${BASE_API_URL}/extract-frames`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: savedVideoName })
      });

      const data = await response.json();
      if (data.success) {
        const fileNameWithoutExt = savedVideoName.split('.').slice(0, -1).join('.');
        const computedPath = `C:\\Users\\EmirB\\OneDrive\\Masaüstü\\Bitirme Projesi\\Diş Projesine Dair Her şey\\Teeth3D\\ASP API\\Teeth3DASPBackend\\Teeth3DASPBackend\\Uploads\\Pictures\\${fileNameWithoutExt}`;
        
        setPicturesFolder(computedPath);
        
        // HEDEF İLK KARENİN STATİK URL'Sİ: ASP.NET StaticFiles kullanıyorsa direkt erişim sağlarız.
        // Eğer static files ayarı yoksa bile görsel yükleme simülasyonu için rotayı tutuyoruz.
        const baseUrlOnly = BASE_API_URL.replace("/api/video", "");
        const frameUrl = `${baseUrlOnly}/Uploads/Pictures/${fileNameWithoutExt}/00000.jpg`;
        setFirstFrameUrl(frameUrl);

        addLog(`✓ Adım 2 Başarılı: Kareler saf sayı formatında (00000.jpg) oluşturuldu.`);
        addLog(`📍 İşaretleme Alanı Aktif! Lütfen görsel üzerinden dişleri seçin.`);
      } else {
        addLog(`✗ Adım 2 Başarısız: ${data.message}`);
      }
    } catch (error) {
      addLog(`!!! Adım 2 Hatası: ${error.message}`);
    } finally {
      setLoadingStep(null);
    }
  };

  // =========================================================
  // ADIM 3: SAM 2.1 SEGMENTASYON OPERASYONU (DİNAMİK)
  // =========================================================
  const handleSegmentation = async () => {
    if (points.length === 0) {
      return alert("Komutanım, diş üzerinde en az bir hedef nokta (Prompt) belirlemelisiniz!");
    }

    setLoadingStep(3);
    addLog(`Adım 3: SAM 2.1 Motoruna ${points.length} dinamik koordinat gönderiliyor. Maskeleme başladı...`);

    try {
      const response = await fetch(`${BASE_API_URL}/segment-frames`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          TargetFolder: picturesFolder, 
          points_json: JSON.stringify(points) // ARTIK STATİK DEĞİL, SEÇTİĞİNİZ NOKTALAR GİDİYOR!
        })
      });

      const data = await response.json();
      if (data.success) {
        const computedSegPath = picturesFolder.replace("Pictures", "SegmentationPictures");
        setSegmentedFolder(computedSegPath);
        addLog(`✓ Adım 3 Başarılı: Dinamik maskeleme bitti.`);
        addLog(`📍 Yeni Üs: ${computedSegPath}`);
      } else {
        addLog(`✗ Adım 3 Başarısız: ${data.message}`);
      }
    } catch (error) {
      addLog(`!!! Adım 3 Hatası: ${error.message}`);
    } finally {
      setLoadingStep(null);
    }
  };

  // =========================================================
  // ADIM 4: COLMAP + OPEN3D NİHAİ 3D MESH ÜRETİMİ
  // =========================================================
  const handleGenerateMesh = async () => {
    setLoadingStep(4);
    addLog("🚀 ADIM 4: OTONOM MODELLEME BAŞLADI! COLMAP ve Open3D devrede (Süre: 5 - 45 dk)...");

    try {
      const response = await fetch(`${BASE_API_URL}/generate-mesh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ SegmentationFolder: segmentedFolder }) 
      });

      const data = await response.json();
      if (data.success) {
        addLog(`🏆 BÜYÜK ZAFER! 3D Diş Modeli otonom olarak üretildi.`);
        addLog(`📍 Çıktı: ${data.final_mesh}`);
      } else {
        addLog(`✗ Adım 4 Başarısız: ${data.message}`);
      }
    } catch (error) {
      addLog(`!!! Adım 4 Hatası: ${error.message}`);
    } finally {
      setLoadingStep(null);
    }
  };

  return (
    <div style={styles.container}>
      <h2 style={styles.title}>🦷 Teeth3D Askeri Komuta Paneli</h2>
      <p style={styles.subtitle}>Dinamik İşaretleme Destekli 3D Rekonstrüksiyon Hattı</p>

      <div style={{ display: 'flex', gap: '20px', flexDirection: 'row', flexWrap: 'wrap' }}>
        
        {/* SOL TARAF: KONTROL PANELİ */}
        <div style={{ flex: 1, minWidth: '400px' }}>
          <div style={styles.card}>
            <h3>📍 Operasyon Aşamaları</h3>
            
            {/* Adım 1 */}
            <div style={styles.stepRow}>
              <input 
                type="file" 
                accept="video/mp4,video/quicktime" 
                onChange={(e) => setVideoFile(e.target.files[0])} 
                disabled={loadingStep !== null}
              />
              <button 
                onClick={handleVideoUpload} 
                disabled={loadingStep !== null || !videoFile}
                style={styles.button(loadingStep === 1)}
              >
                {loadingStep === 1 ? "Yükleniyor..." : "1. Videoyu Yükle"}
              </button>
            </div>

            {/* Adım 2 */}
            <div style={styles.stepRow}>
              <button 
                onClick={handleExtractFrames} 
                disabled={loadingStep !== null || !savedVideoName}
                style={styles.button(loadingStep === 2)}
              >
                {loadingStep === 2 ? "Kareler Çıkarılıyor..." : "2. 60 Kareye Böl"}
              </button>
            </div>

            {/* Adım 3 */}
            <div style={styles.stepRow}>
              <div>
                <button 
                  onClick={handleSegmentation} 
                  disabled={loadingStep !== null || !picturesFolder || points.length === 0}
                  style={styles.button(loadingStep === 3)}
                >
                  {loadingStep === 3 ? "SAM 2.1 Çalışıyor..." : "3. SAM 2.1 Maskeleme"}
                </button>
                <div style={{ fontSize: '12px', marginTop: '5px', color: points.length > 0 ? '#10b981' : '#ef4444' }}>
                  {points.length > 0 ? `📍 ${points.length} Nokta Seçildi` : "⚠️ Nokta seçimi bekleniyor"}
                </div>
              </div>
            </div>

            {/* Adım 4 */}
            <div style={styles.stepRow}>
              <button 
                onClick={handleGenerateMesh} 
                disabled={loadingStep !== null || !segmentedFolder}
                style={styles.button(loadingStep === 4, true)}
              >
                {loadingStep === 4 ? "COLMAP İşliyor..." : "🚀 4. 3D Model Üret"}
              </button>
            </div>
          </div>

          {/* DURUM GÜNLÜĞÜ */}
          <div style={styles.logCard}>
            <h4 style={{ margin: '0 0 10px 0', color: '#4ade80' }}>📋 Taktiksel Durum Günlüğü</h4>
            <div style={styles.logBox}>
              {statusLogs.map((log, index) => (
                <div key={index} style={styles.logLine(log)}>{log}</div>
              ))}
            </div>
          </div>
        </div>

        {/* SAĞ TARAF: DİNAMİK GÖRSEL İŞARETLEME ALANI */}
        {picturesFolder && (
          <div style={{ ...styles.card, flex: 1, minWidth: '400px', textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
              <h3 style={{ margin: 0 }}>🎯 Hedef İşaretleme Alanı (00000.jpg)</h3>
              <button onClick={clearPoints} style={styles.clearBtn}>Noktaları Temizle</button>
            </div>
            <p style={{ fontSize: '13px', color: '#6b7280', margin: '0 0 15px 0' }}>
              Aşağıdaki görsel üzerinde segmente etmek istediğiniz diş/nesne üzerine tıklayarak noktalar koyun.
            </p>
            
            <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', border: '2px solid #10b981', borderRadius: '8px', overflow: 'hidden' }}>
              {/* İlk Kare Görseli */}
              <img 
                src={firstFrameUrl} 
                alt="İlk Kare" 
                onClick={handleImageClick}
                style={{ maxWidth: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
                onError={(e) => {
                  // Eğer ASP.NET static file sunumu henüz kapalıysa jürinin önünde kırık resim görünmesin diye yerel geliştirme uyarısı
                  e.target.onerror = null;
                  e.target.style.display = 'none';
                  addLog("!!! UYARI: Ekranda görsel yüklenemedi. ASP.NET'te 'app.UseStaticFiles()' açık mı? Çözüm için el yordamıyla sanal tıklama yapabilirsiniz.");
                }}
              />
              
              {/* Tıklanan Noktaları Görsel Üzerinde Canlı Olarak İşaretleme */}
              {points.map((pt, idx) => {
                // Not: Orijinal piksel koordinatlarını ekrandaki %'lik dilime çevirerek CSS konumlandırması yapıyoruz
                const imgElement = document.querySelector('img[alt="İlk Kare"]');
                if (!imgElement) return null;
                const xPercent = (pt[0] / imgElement.naturalWidth) * 100;
                const yPercent = (pt[1] / imgElement.naturalHeight) * 100;

                return (
                  <div key={idx} style={{
                    position: 'absolute',
                    left: `${xPercent}%`,
                    top: `${yPercent}%`,
                    width: '12px',
                    height: '12px',
                    backgroundColor: '#ef4444',
                    border: '2px solid white',
                    borderRadius: '50%',
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: 'none',
                    boxShadow: '0 0 8px rgba(239, 68, 68, 0.8)'
                  }} />
                );
              })}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

const styles = {
  container: { padding: '30px', fontFamily: '"Segoe UI", Roboto, Helvetica, Arial, sans-serif', backgroundColor: '#f0f2f5', minHeight: '100vh', color: '#111827' },
  title: { color: '#047857', margin: '0 0 5px 0' },
  subtitle: { color: '#6b7280', fontSize: '15px', margin: '0 0 25px 0' },
  card: { backgroundColor: '#ffffff', padding: '25px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)', marginBottom: '25px' },
  stepRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '15px 0', borderBottom: '1px solid #e5e7eb' },
  logCard: { backgroundColor: '#1f2937', padding: '20px', borderRadius: '12px', color: '#f9fafb' },
  logBox: { height: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '14px', fontFamily: 'ui-monospace, monospace' },
  clearBtn: { backgroundColor: '#6b7280', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600' },
  button: (isActive, isRocket = false) => ({
    backgroundColor: isActive ? '#f59e0b' : (isRocket ? '#ef4444' : '#10b981'),
    color: '#ffffff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: isActive ? 'not-allowed' : 'pointer', fontWeight: '600',
    opacity: isActive ? 0.7 : 1, transition: 'all 0.2s ease-in-out', minWidth: '180px'
  }),
  logLine: (text) => ({
    color: text.includes("✓") ? "#34d399" : (text.includes("✗") || text.includes("!!!") ? "#f87171" : (text.includes("🚀") || text.includes("🎯") ? "#60a5fa" : "#d1d5db")),
    borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px'
  })
};