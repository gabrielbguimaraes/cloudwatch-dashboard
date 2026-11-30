import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Circle, Rect, G } from 'react-native-svg';

export const AuthTechBackground: React.FC = () => (
  <View style={styles.container} pointerEvents="none">
    <Svg width="100%" height="100%" viewBox="0 0 400 840" preserveAspectRatio="xMidYMid slice">
      {/* Rede no canto superior esquerdo */}
      <G opacity={0.14} stroke="#38BDF8" strokeWidth={1.1} fill="#38BDF8">
        <Path d="M-10 42 L68 78 L128 36 L176 92 L92 128 L34 150 Z" fill="none" />
        <Path d="M68 78 L92 128 M128 36 L158 -6 M34 150 L-12 204 M176 92 L226 112" fill="none" />
        <Circle cx="68" cy="78" r="3" />
        <Circle cx="128" cy="36" r="2.8" />
        <Circle cx="176" cy="92" r="2.4" />
        <Circle cx="92" cy="128" r="3" />
        <Circle cx="34" cy="150" r="2.6" />
        <Circle cx="226" cy="112" r="2" />
      </G>

      {/* Trilhas de circuito e silhueta de racks no topo direito */}
      <G opacity={0.12} stroke="#38BDF8" strokeWidth={1.2} fill="none">
        <Path d="M250 18 V74 L286 110 H364" />
        <Path d="M274 0 V58 L308 92 H398" />
        <Path d="M312 140 H264 L244 160 V228" />
        <Circle cx="250" cy="18" r="2.5" fill="#38BDF8" />
        <Circle cx="364" cy="110" r="2.5" fill="#38BDF8" />
        <Circle cx="244" cy="228" r="2.5" fill="#38BDF8" />

        {/* Racks superiores minimalistas */}
        <Rect x="322" y="26" width="58" height="22" rx="3" stroke="#64748B" />
        <Rect x="322" y="54" width="58" height="22" rx="3" stroke="#64748B" />
        <Rect x="322" y="82" width="58" height="22" rx="3" stroke="#64748B" />
        <Path d="M330 37 H354 M330 65 H354 M330 93 H354" stroke="#64748B" />
        <Circle cx="370" cy="37" r="2" fill="#38BDF8" />
        <Circle cx="370" cy="65" r="2" fill="#38BDF8" />
        <Circle cx="370" cy="93" r="2" fill="#38BDF8" />
      </G>

      {/* Arcos concentricos sutis atras do card central */}
      <G opacity={0.07} stroke="#38BDF8" strokeWidth={1.2} fill="none">
        <Circle cx="200" cy="410" r="145" strokeDasharray="10 8" />
        <Circle cx="200" cy="410" r="185" strokeDasharray="4 10" />
      </G>

      {/* Racks e trilhas verticais no canto inferior esquerdo */}
      <G opacity={0.12} stroke="#38BDF8" strokeWidth={1.2} fill="none">
        <Rect x="16" y="654" width="76" height="28" rx="4" stroke="#64748B" />
        <Rect x="16" y="690" width="76" height="28" rx="4" stroke="#64748B" />
        <Rect x="16" y="726" width="76" height="28" rx="4" stroke="#64748B" />
        <Rect x="16" y="762" width="76" height="28" rx="4" stroke="#64748B" />
        <Path d="M28 668 H62 M28 704 H62 M28 740 H62 M28 776 H62" stroke="#64748B" />
        <Circle cx="78" cy="668" r="2.3" fill="#38BDF8" />
        <Circle cx="78" cy="704" r="2.3" fill="#38BDF8" />
        <Circle cx="78" cy="740" r="2.3" fill="#38BDF8" />
        <Circle cx="78" cy="776" r="2.3" fill="#38BDF8" />

        <Path d="M116 838 V720 L144 692 V626" />
        <Path d="M138 838 V742 L166 714 V662" />
        <Circle cx="144" cy="626" r="2.5" fill="#38BDF8" />
        <Circle cx="166" cy="662" r="2.5" fill="#38BDF8" />
      </G>

      {/* Constelacao de nos no canto inferior direito */}
      <G opacity={0.14} stroke="#38BDF8" strokeWidth={1.1} fill="#38BDF8">
        <Path d="M238 764 L296 720 L356 756 L412 710 M296 720 L318 668 L378 692 L356 756 M238 764 L280 818 L356 756" fill="none" />
        <Circle cx="238" cy="764" r="2.8" />
        <Circle cx="296" cy="720" r="3.2" />
        <Circle cx="356" cy="756" r="3" />
        <Circle cx="318" cy="668" r="2.4" />
        <Circle cx="378" cy="692" r="2.4" />
        <Circle cx="280" cy="818" r="2.6" />
      </G>
    </Svg>
  </View>
);

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0B1120',
  },
});
