// WebCal reference programs; source links are included with each entry.
export const catalog=[
  {
    "id": "linear",
    "name": "聯立二元一次",
    "url": "https://webcal.freetzi.com/casio.fx-50FH/simultaneous1.htm",
    "mode": "COMP",
    "source": "?→A: ?→B: ?→C: ?→D: ?→X: ?→Y: AX-DB→M: M⁻¹(CX-YB→X◢ M⁻¹(AY-DC→Y",
    "description": "ax + by = c；dx + ey = f。依次輸入 a、b、c、d、e、f；EXE 查看 x、y。"
  },
  {
    "id": "cubic",
    "name": "一元三次（保留係數 · 123 B）",
    "url": "https://webcal.freetzi.com/casio.fx-50FH/cubic1.htm",
    "mode": "CMPLX",
    "source": "?→A: ?→B: ?→C: ?→D: 9A(BC-3AD)┘2-B³→M: √(M²+(3AC-B²)³ M+: If Ans=Conjg(Ans: Then cbrt(M)+cbrt(M-2Ans: Else 2cbrt(Abs(M))cos(3⁻¹arg(M: IfEnd: (Ans-B)┘(3A◢ -B┘A-Ans→M: M┘2: Ans+√(-3Ans²-BM┘A-C┘A M-◢ M",
    "description": "ax³ + bx² + cx + d = 0，a≠0。依次輸入 a、b、c、d；EXE 查看三根，SHIFT → EXE 切換實部／虛部。保留輸入係數 A/B/C/D，第三根存 M。"
  },
  {
    "id": "cubic-roots",
    "name": "一元三次（保留三根 · 126 B）",
    "url": "https://webcal.freetzi.com/casio.fx-50FH/cubic1.htm",
    "mode": "CMPLX",
    "source": "?→A: ?→B: -B┘(3A→B: ?→C: C┘A→C: ?→M: B³-BAns┘2-M┘(2A→M: √((C┘3-B²)³+Ans² M+: If Ans=Conjg(Ans: Then cbrt(M)+cbrt(M-2Ans: Else 2cbrt(Abs(M))cos(3⁻¹arg(M: IfEnd: Ans+B→A◢ 3B-Ans→M: M┘2+√(AM-C+M²┘4 M- →B◢ M",
    "description": "ax³ + bx² + cx + d = 0，a≠0。依次在 A?、B?、C?、M? 輸入 a、b、c、d；EXE 讀完三根後，A/B/M 分別保留第一／二／三根，原係數不保留。可按 ALPHA 加對應變數鍵繼續計算；SHIFT → EXE 切換實部／虛部。採用 WebCal 公開存根版。"
  }
];
