import React, { useState, useRef } from 'react';

const ToothSegmenter = () => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [resultImage, setResultImage] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  
  // YENİ: Lazer hedeflerini tutan cephanelik
  const [clicks, setClicks] = useState([]); 
  
  const imageRef = useRef(null);

  // 1. Dosya Seçimi İşlemi
  const handleFileChange = (event) => {
    const file = event.target.files[0];
    if (file) {
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setResultImage(null); 
      setError(null);
      setClicks([]); // Yeni fotoğrafta eski hedefleri temizle
    }
  };

  // 2. Fotoğrafa Tıklama (Lazer İşaretleme) İşlemi
  const handleImageClick = (event) => {
    if (!selectedFile || isLoading) return;

    // Maksimum 4 namlu sınırımız var
    if (clicks.length >= 4) {
      alert("Albayım, maksimum 4 lazer noktası atabilirsin!");
      return;
    }

    const rect = imageRef.current.getBoundingClientRect();
    const scaleX = imageRef.current.naturalWidth / rect.width;
    const scaleY = imageRef.current.naturalHeight / rect.height;

    // API'ye gidecek gerçek çözünürlük koordinatları
    const realX = Math.round((event.clientX - rect.left) * scaleX);
    const realY = Math.round((event.clientY - rect.top) * scaleY);

    // Ekranda kırmızı noktayı çizmek için görsel koordinatlar
    const displayX = event.clientX - rect.left;
    const displayY = event.clientY - rect.top;

    console.log(`--- [LAZER ${clicks.length + 1} KİLİTLENDİ] Gerçek: X=${realX}, Y=${realY} ---`);

    // Yeni hedefi cephaneliğe ekle
    setClicks([...clicks, { x: realX, y: realY, displayX, displayY }]);
  };

  // 3. Hedefleri API'ye Gönderme (Ateşleme) İşlemi
  const handleSegment = async () => {
    if (!selectedFile || clicks.length === 0) return;

    setIsLoading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      // Tıklanan noktaları Python'ın beklediği formatta form'a diz
      clicks.forEach((click, index) => {
        if (index === 0) {
          formData.append('pointX', click.x.toString());
          formData.append('pointY', click.y.toString());
        } else {
          formData.append(`p${index + 1}X`, click.x.toString());
          formData.append(`p${index + 1}Y`, click.y.toString());
        }
      });

      // Python Sunucusuna Vur (Port 8001)
      const response = await fetch('http://localhost:8001/segment-tooth', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`Sunucu Hatası: ${response.status}`);
      }

      // Gelen fotoğrafı (Blob) al ve ekranda göstermek için URL'e çevir
      const imageBlob = await response.blob();
      const resultImageUrl = URL.createObjectURL(imageBlob);
      setResultImage(resultImageUrl);

    } catch (err) {
      console.error(err);
      setError("Operasyon başarısız oldu albayım. API açık mı?");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto', fontFamily: 'sans-serif', padding: '20px' }}>
      <h2>🦷 Diş Keskin Nişancı Paneli (SAM 2D - Çok Namlulu)</h2>
      
      <div style={{ marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <input 
          type="file" 
          accept="image/*" 
          onChange={handleFileChange} 
          style={{ padding: '10px', border: '1px solid #ccc', borderRadius: '5px' }}
        />
        
        {/* YENİ: Kontrol Butonları */}
        <button 
          onClick={() => setClicks([])} 
          disabled={clicks.length === 0 || isLoading}
          style={{ padding: '10px 15px', cursor: (clicks.length === 0 || isLoading) ? 'not-allowed' : 'pointer' }}
        >
          🧹 Temizle
        </button>
        
        <button 
          onClick={handleSegment} 
          disabled={clicks.length === 0 || isLoading}
          style={{ 
            padding: '10px 20px', 
            backgroundColor: (clicks.length === 0 || isLoading) ? '#ccc' : '#dc3545', 
            color: 'white', 
            border: 'none', 
            borderRadius: '5px',
            fontWeight: 'bold',
            cursor: (clicks.length === 0 || isLoading) ? 'not-allowed' : 'pointer' 
          }}
        >
          {isLoading ? "Kesiliyor..." : "🔥 Lazerleri Ateşle"}
        </button>
      </div>

      {error && (
        <div style={{ color: 'red', padding: '10px', border: '1px solid red', marginBottom: '20px' }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', gap: '20px' }}>
        {/* SOL: Girdi Fotoğrafı */}
        {previewUrl && (
          <div style={{ flex: 1 }}>
            <h3>Hedef Fotoğraf (1-4 Kere Tıkla)</h3>
            <div 
              style={{ 
                position: 'relative', 
                display: 'inline-block',
                cursor: isLoading ? 'wait' : 'crosshair',
                border: '2px solid #007bff'
              }}
              onClick={handleImageClick}
            >
              <img 
                ref={imageRef}
                src={previewUrl} 
                alt="Hedef" 
                style={{ maxWidth: '100%', display: 'block' }} 
              />
              
              {/* YENİ: Tıklanan yerlere Kırmızı Hedef Noktaları çiz */}
              {clicks.map((click, i) => (
                <div 
                  key={i} 
                  style={{
                    position: 'absolute',
                    left: click.displayX - 10,
                    top: click.displayY - 10,
                    width: '20px',
                    height: '20px',
                    backgroundColor: 'red',
                    borderRadius: '50%',
                    border: '2px solid white',
                    pointerEvents: 'none',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    color: 'white',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    boxShadow: '0 0 5px rgba(0,0,0,0.5)'
                  }}
                >
                  {i + 1}
                </div>
              ))}

              {isLoading && (
                <div style={{
                  position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, 
                  backgroundColor: 'rgba(255,255,255,0.7)', 
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 'bold', fontSize: '20px', zIndex: 10
                }}>
                  SAM Bıçağı Çalışıyor...
                </div>
              )}
            </div>
            <p style={{ fontSize: '12px', color: '#666' }}>
              Mühimmat Durumu: {clicks.length}/4 Lazer kilitlendi. Objenin farklı yerlerine tıklayıp "Ateşle"ye bas.
            </p>
          </div>
        )}

        {/* SAĞ: Çıktı Fotoğrafı */}
        {resultImage && (
          <div style={{ flex: 1 }}>
            <h3>SAM Çıktısı (Temiz Obje)</h3>
            <div style={{ border: '2px solid #28a745' }}>
              <img 
                src={resultImage} 
                alt="Temizlenmiş Obje" 
                style={{ maxWidth: '100%', display: 'block', backgroundColor: '#000' }} 
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ToothSegmenter;