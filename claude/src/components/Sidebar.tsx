import React from 'react';
import { Box, Text } from '../ink.js';

type SidebarProps = {
  onClose: () => void;
};

const g = '─'.repeat(28);

export function Sidebar({ onClose }: SidebarProps) {
  return (
    <Box
      width={32}
      flexDirection="column"
      backgroundColor="rgb(30,30,40)"
      borderStyle="round"
      borderColor="rgb(100,100,140)"
      paddingX={1}
      paddingTop={1}
    >
      <Box flexDirection="row" justifyContent="space-between" marginBottom={1}>
        <Text bold color="rgb(150,150,200)">☰ Menu</Text>
        <Box onClick={onClose} paddingX={1}>
          <Text color="rgb(200,100,100)">✕</Text>
        </Box>
      </Box>
      <Box flexDirection="column" gap={1} marginBottom={1}>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text color="rgb(100,200,100)">●</Text>
          <Text color="rgb(180,180,200)">Connected</Text>
        </Box>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text color="rgb(100,100,200)">●</Text>
          <Text color="rgb(180,180,200)">LSP Active</Text>
        </Box>
      </Box>
      <Box height={1}><Text color="rgb(80,80,100)">{g}</Text></Box>
      <Box flexDirection="column" gap={1} marginTop={1}>
        <Text bold color="rgb(150,150,200)">Model</Text>
        <Text color="rgb(180,200,180)">{process.env.ANTHROPIC_MODEL || 'deepseek-v4-flash-free'}</Text>
      </Box>
      <Box height={1} marginTop={1}><Text color="rgb(80,80,100)">{g}</Text></Box>
      <Box flexDirection="column" gap={1} marginTop={1}>
        <Text bold color="rgb(150,150,200)">Session</Text>
        <Text color="rgb(180,180,200)">Context: 100M</Text>
        <Text color="rgb(180,180,200)">Mode: Bypass</Text>
      </Box>
      <Box height={1} marginTop={1}><Text color="rgb(80,80,100)">{g}</Text></Box>
      <Box flexDirection="column" gap={1} marginTop={1}>
        <Text bold color="rgb(150,150,200)">Quick</Text>
        <Box paddingX={1} onClick={() => {}}><Text color="rgb(180,180,200)">/model</Text></Box>
        <Box paddingX={1} onClick={() => {}}><Text color="rgb(180,180,200)">/theme</Text></Box>
        <Box paddingX={1} onClick={() => {}}><Text color="rgb(180,180,200)">/config</Text></Box>
      </Box>
    </Box>
  );
}
