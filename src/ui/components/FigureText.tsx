// FigureText (DESIGN §6.1, §6.3): a load or count set like a gym scoreboard: the numbers large and
// condensed, the words around them small, so "72.5 kg" reads as 72.5 at a glance.
import { Text } from 'react-native';

import { useColors } from '../theme';
import { useTypography } from '../typography';

export interface FigureTextProps {
  /** As the formatters give it, e.g. "72.5 kg", "22.5 kg × 2", "BW +20 kg", "AMRAP". */
  text: string;
  color?: string;
}

export function FigureText({ text, color }: FigureTextProps) {
  const c = useColors();
  const type = useTypography();
  const ink = color ?? c.ink;
  // Odd entries are the numbers: "22.5 kg × 2" gives ["", "22.5", " kg × ", "2", ""].
  const parts = text.split(/(\d[\d.,:]*)/);
  if (parts.length === 1) return <Text style={[type.title, { color: ink }]}>{text}</Text>;
  return (
    <Text style={[type.scoreboard, { color: ink }]}>
      {parts.map((part, i) =>
        i % 2 === 1 || part === '' ? (
          part
        ) : (
          <Text key={i} style={[type.label, { color: c.inkMuted }]}>
            {part}
          </Text>
        ),
      )}
    </Text>
  );
}
