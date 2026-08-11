import React, { useState, useRef } from 'react';

const SamRadar = () => {
  const [files, setFiles] = useState([]);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [points, setPoints] = useState([]);
  const [status, setStatus] = useState('Bekliyor'); // Bekliyor, Yükleniyor, Tamamlandı, Hata
  const imageRef = useRef(null);

  // 1. MÜHİMMATLARI (FOTOĞRAFLARI) YÜKLEME
  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files);
    if (selectedFiles.length === 0) return;

    // SAM 2'nin kafası karışmasın diye dosyaları isme göre sıralıyoruz (000.jpg, 001.jpg...)
    const sortedFiles = selectedFiles.sort((a, b) => a.name.localeCompare(b.name));
    setFiles(sortedFiles);

    // İlk fotoğrafı (Frame 0) radara (ekrana) yansıt
    const firstImage = URL.createObjectURL(sortedFiles[0]);
    setPreviewUrl(firstImage);
    setPoints([]); // Yeni harekat, eski hedefleri sıfırla
    setStatus('Hedef Bekleniyor');
  };

  // 2. RADAR ÜZERİNDE HEDEF İŞARETLEME (TIKLAMA)
  const handleImageClick = (e) => {
    if (!imageRef.current) return;

    // Tıklanan yerin piksel koordinatlarını orijinal fotoğraf boyutuna göre hesapla
    const rect = imageRef.current.getBoundingClientRect();
    const scaleX = imageRef.current.naturalWidth / rect.width;
    const scaleY = imageRef.current.naturalHeight / rect.height;

    const x = Math.round((e.clientX - rect.left) * scaleX);
    const y = Math.round((e.clientY - rect.top) * scaleY);

    // Yeni hedefi listeye ekle
    setPoints([...points, [x, y]]);
  };

  // Yanlış hedefi silmek için
  const clearPoints = () => setPoints([]);

  // 3. TAARRUZ EMRİ (BACKEND'E GÖNDERME)
  const fireTaarruz = async () => {
    if (files.length === 0) {
      alert("Komutanım, mühimmat (fotoğraf) yüklemediniz!");
      return;
    }
    if (points.length === 0) {
      alert("Komutanım, haritada hiç hedef (nokta) işaretlemediniz!");
      return;
    }

    setStatus('SAM 2 Motoru Çalışıyor... Taarruz Başladı!');

    const formData = new FormData();
    
    // Tüm fotoğrafları şarjöre (formData) bas
    files.forEach((file) => {
      formData.append('files', file);
    });

    // Koordinatları JSON string'e çevirip ekle
    formData.append('points_json', JSON.stringify(points));

    try {
      // Füze ateşlendi (FastAPI portun 8001 ise burayı ona göre ayarla)
      const response = await fetch('http://localhost:8001/segment-video', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();

      if (response.ok) {
        setStatus(`Zafer! ${result.mesaj}`);
      } else {
        setStatus(`Pusuya Düşürüldük: ${result.detail}`);
      }
    } catch (error) {
      setStatus(`Telsiz Bağlantısı Koptu: ${error.message}`);
    }
  };

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto', fontFamily: 'sans-serif', padding: '20px' }}>
      <h2 style={{ textAlign: 'center', color: '#d32f2f' }}>🎯 SAM 2 Kıtalararası Radar Sistemi</h2>
      
      {/* KONTROL PANELİ */}
      <div style={{ background: '#f5f5f5', padding: '15px', borderRadius: '8px', marginBottom: '20px' }}>
        <input 
          type="file" 
          multiple 
          accept="image/*" 
          onChange={handleFileChange} 
          style={{ marginBottom: '10px' }}
        />
        <p><strong>Yüklenen Mühimmat:</strong> {files.length} Fotoğraf</p>
        <p><strong>Durum:</strong> <span style={{ color: status.includes('Zafer') ? 'green' : 'black' }}>{status}</span></p>
        
        <button 
          onClick={clearPoints} 
          style={{ marginRight: '10px', padding: '10px 15px', cursor: 'pointer' }}
          disabled={points.length === 0}
        >
          🧹 Hedefleri Temizle
        </button>
        
        <button 
          onClick={fireTaarruz} 
          style={{ padding: '10px 20px', background: '#d32f2f', color: 'white', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}
          disabled={files.length === 0 || points.length === 0 || status.includes('Çalışıyor')}
        >
          🚀 TAARRUZ EMRİ VER (SEGMENTE ET)
        </button>
      </div>

      {/* RADAR EKRANI (İLK FOTOĞRAF) */}
      {previewUrl && (
        <div style={{ position: 'relative', display: 'inline-block', border: '2px solid #333' }}>
          <img 
            ref={imageRef}
            src={previewUrl} 
            alt="Radar Önizleme" 
            onClick={handleImageClick}
            style={{ display: 'block', maxWidth: '100%', cursor: 'crosshair' }}
          />
          
          {/* İŞARETLENEN NOKTALARI EKRANDA ÇİZ (Yeşil Lazer Noktaları) */}
          {points.map((pt, index) => {
            if (!imageRef.current) return null;
            // Ekranda doğru yere oturması için Yüzdelik (Percentage) hesaplaması yapıyoruz
            const percentX = (pt[0] / imageRef.current.naturalWidth) * 100;
            const percentY = (pt[1] / imageRef.current.naturalHeight) * 100;

            return (
              <div 
                key={index}
                style={{
                  position: 'absolute',
                  left: `${percentX}%`,
                  top: `${percentY}%`,
                  width: '12px',
                  height: '12px',
                  background: '#00ff00',
                  border: '2px solid black',
                  borderRadius: '50%',
                  transform: 'translate(-50%, -50%)', // Tam tıklanan merkeze hizala
                  pointerEvents: 'none' // Tıklamayı engellemesin
                }}
                title={`Hedef ${index + 1}: X:${pt[0]} Y:${pt[1]}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SamRadar;