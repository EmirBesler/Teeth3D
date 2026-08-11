import React, { useState, useRef } from 'react';

const VideoSlicer = () => {
  const [status, setStatus] = useState("Sistem Hazır. Video Bekleniyor...");
  const [progress, setProgress] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);

  // Arka planda videoyu oynatıp fotoğrafları çekeceğimiz gizli radar araçları
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const handleVideoUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    setIsProcessing(true);
    setStatus("Video analizi başladı. Şarjör dolduruluyor...");
    setProgress(0);

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    
    // Videoyu tarayıcıya yükle
    video.src = URL.createObjectURL(file);
    video.load();

    // Video meta verilerinin (süresinin ve boyutunun) yüklenmesini bekle
    await new Promise((resolve) => {
      video.onloadedmetadata = () => {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        resolve();
      };
    });

    const duration = video.duration;
    const FRAME_COUNT = 60;
    const step = duration / FRAME_COUNT;
    const extractedFrames = [];

    setStatus(`60 kare cımbızla çekiliyor... (Süre: ${duration.toFixed(1)} sn)`);

    // Videoyu 60 eşit noktada durdurup ekran görüntüsü alma
    for (let i = 0; i < FRAME_COUNT; i++) {
      video.currentTime = i * step;
      
      // Videonun o saniyeye tam olarak gitmesini (seek) bekle
      await new Promise((resolve) => {
        video.onseeked = resolve;
      });

      // Görüntüyü canvas'a çiz ve .jpg olarak (Blob) al
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      
      // Blob'u gerçek bir File (Dosya) nesnesine çevir
      const frameFile = new File([blob], `frame_${String(i).padStart(4, '0')}.jpg`, { type: 'image/jpeg' });
      extractedFrames.push(frameFile);
      
      setProgress(Math.round(((i + 1) / FRAME_COUNT) * 100));
    }

    setStatus("60 kare başarıyla çıkarıldı! SAM 2.1 motoruna ateşleniyor...");
    await sendToPython(extractedFrames);
  };

  const sendToPython = async (frames) => {
    const formData = new FormData();
    
    // 60 kareyi SAM 2.1'in beklediği 'files' formatında formData'ya ekle
    frames.forEach((frame) => {
      formData.append('files', frame);
    });

    // SAM 2.1'in hedefi takip etmesi için [x, y] koordinatlarına ihtiyacı var.
    // NOT: Gerçek projende kullanıcı ilk kareye tıklayıp bu koordinatları belirlemelidir.
    // Şimdilik sistem çökmesin diye merkeze geçici bir hedef (dummy point) atıyoruz.
    const dummyPoints = [[canvasRef.current.width / 2, canvasRef.current.height / 2]];
    formData.append('points_json', JSON.stringify(dummyPoints));

    try {
      const response = await fetch('http://127.0.0.1:8001/segment-video', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        const result = await response.json();
        setStatus(`🏆 Zafer! SAM 2.1 işlemi tamamladı. Temizlenen mühimmat klasörü: ${result.hedef_klasor}`);
      } else {
        setStatus("!!! Karargah ile bağlantı koptu veya motor arızalandı.");
      }
    } catch (error) {
      setStatus(`!!! Kritik Hata: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div style={{ padding: '20px', fontFamily: 'monospace', maxWidth: '500px', margin: '0 auto', border: '1px solid #ccc', borderRadius: '8px' }}>
      <h2>🚁 SAM 2.1 Video Taarruz Paneli</h2>
      
      <input 
        type="file" 
        accept="video/mp4,video/x-m4v,video/*" 
        onChange={handleVideoUpload} 
        disabled={isProcessing}
        style={{ marginBottom: '20px', display: 'block' }}
      />

      <div style={{ background: '#eee', padding: '10px', borderRadius: '4px', marginBottom: '10px' }}>
        <strong>Radar Durumu: </strong> {status}
      </div>

      {isProcessing && (
        <div style={{ width: '100%', background: '#ddd', height: '20px', borderRadius: '10px', overflow: 'hidden' }}>
          <div style={{ width: `${progress}%`, background: 'green', height: '100%', transition: 'width 0.2s' }}></div>
        </div>
      )}

      {/* Arka planda çalışan görünmez motorlar (Video ve Canvas) */}
      <video ref={videoRef} style={{ display: 'none' }} muted playsInline />
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  );
};

export default VideoSlicer;