import React, { useRef, useEffect, useState } from 'react';
import WebTorrent from 'webtorrent';
import { Box, LinearProgress, Typography } from '@mui/material';

interface WebTorrentPlayerProps {
  magnet: string;
  onClose?: () => void;
}

export const WebTorrentPlayer: React.FC<WebTorrentPlayerProps> = ({ magnet, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Connessione...');
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const client = new WebTorrent();
    
    client.add(magnet, (torrent) => {
      const file = torrent.files.find((file) => file.name.endsWith('.mp4'));
      if (!file) {
        setStatus('Formato non supportato (solo MP4)');
        return;
      }

      const url = URL.createObjectURL(file);
      if (videoRef.current) {
        videoRef.current.src = url;
        videoRef.current.play();
      }

      torrent.on('download', () => {
        const pct = ((torrent.downloaded / torrent.length) * 100).toFixed(1);
        setProgress(Number(pct));
        setStatus(`Streaming... ${pct}%`);
      });
    });

    return () => {
      client.destroy();
    };
  }, [magnet]);

  return (
    <Box sx={{ width: '100%', maxWidth: 900, margin: '0 auto', position: 'relative' }}>
      <video 
        ref={videoRef} 
        controls 
        style={{ width: '100%', borderRadius: 8 }}
      />
      <Box sx={{ mt: 2 }}>
        <LinearProgress variant="determinate" value={progress} />
        <Typography variant="caption" display="block" sx={{ mt: 1 }}>
          {status}
        </Typography>
      </Box>
    </Box>
  );
};
