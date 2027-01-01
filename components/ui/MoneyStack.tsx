import React from 'react';
import { View, StyleProp, TextStyle } from 'react-native';
import { CurrencyText } from './CurrencyText';
import type { MoneyTotal } from '../../utils/currency';

/** مجاميع كل عملة في سطرها — عشان الدرهم ما ينجمع على الريال. */
export function MoneyStack({ totals, size = 14, color, style, align = 'flex-start', inline }: {
  totals: MoneyTotal[]; size?: number; color?: string; style?: StyleProp<TextStyle>;
  align?: 'flex-start' | 'center'; inline?: boolean;
}) {
  if (!totals.length) return <CurrencyText amount={0} size={size} color={color} style={style} />;
  return (
    <View style={inline
      ? { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 24, rowGap: 2 }
      : { alignItems: align, gap: 2 }}>
      {totals.map(t => <CurrencyText key={t.currency} amount={t.amount} currency={t.currency} size={size} color={color} style={style} />)}
    </View>
  );
}
