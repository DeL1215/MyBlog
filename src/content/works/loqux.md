---
title: Loqux
description: 做語音助理用的 Python 套件。幾行程式就能讓機器人聽、看、說話，還能執行你寫的函式。
year: 2026
tools:
  - Python
  - Claude
  - ElevenLabs
role: 個人作品
cover: /images/loqux.webp
coverAlt: Loqux 的標誌：用像素畫成的戴頭盔人像，旁邊是套件名稱
repositoryUrl: https://github.com/DeL1215/loqux
---

Loqux 把麥克風、喇叭和鏡頭接成一個語音助理，給機器人和放在桌上的小助手用。模型都在雲端執行，所以一台筆電或單板電腦就夠，不需要 GPU。

```bash
pip install loqux
```

## 用起來像這樣

寫一段提示詞，再把想讓它執行的動作寫成一般的 Python 函式：

```python
from typing import Literal
from loqux import Peripherals, VoiceAgent

agent = VoiceAgent(
    prompt="You are Pixel, a small robot on wheels.",
    mode="voice_control",
    peripherals=Peripherals(),
)

@agent.command
def move(direction: Literal["forward", "back"], meters: float):
    """Drive forward or back. At most 2 meters."""
    print(f"Moving {direction} {meters} m")

agent.open(keep_open=True)
agent.run()
```

對它說「go forward one meter」，它會開口回答，同時呼叫 `move(direction="forward", meters=1.0)`。

![在終端機執行 loqux run 的畫面：上方是彩色字元畫成的人像，下方是一段範例對話](../../assets/loqux-terminal.png)

## 怎麼運作

1. 有人開始說話後，聲音一邊錄一邊送去辨識。
2. 判斷對方說完了，就把文字和鏡頭當下拍的照片一起交給 Claude。
3. Claude 的回答逐字傳回來，第一句話一完整就先念出來，不等整段寫完。
4. 如果 Claude 決定執行動作，Loqux 會先檢查參數，再呼叫對應的函式，並把結果交回給它。

## 幾個取捨

**怎麼知道對方說完了。** 只等安靜並不可靠，因為人說話中間會停頓，等太久又顯得遲鈍。所以主要看說話的內容來判斷，再確認麥克風至少安靜了 150 毫秒，避免搶話。

**說話時不聽。** 喇叭就在麥克風旁邊，邊說邊聽會把自己的聲音當成新的問題。代價是不能用說話打斷它，要按鍵或由程式停止。

**只做一件事。** 它不支援電話、瀏覽器或本地模型，只專心處理人和裝置當面對話，換來的是不必自己組裝整條流程。

## 目前狀態

2026 年 12 月在 PyPI 發布第一個 beta 版，採 Apache 2.0 授權，可以在 Windows 和 Linux 上執行，包括 ARM 單板電腦。1.0 版之前，用法還可能改變。
