# 更新日志 · Changelog

## 1.5.0 · 2026-12-29

### 网址补全

- 打开新标签页就输入首字母，即使常用网站列表稍后才加载，也能接着补全。退格、粘贴、移动光标或离开搜索框后，不会再替你补回去。
- 优先匹配完整主机名，也能按主域名开头查找。例如输入 `d` 可以补成 `deepseek.com`，建议中标明 `chat.deepseek.com`，回车打开原网址。自己打完整的 `deepseek.com` 不会被改成子域名。
- 常用网站和固定网站都没匹配到时，可从已启用的本机书签联想中补全。仍需允许读取最常访问列表，没有新增权限。

### 时钟与操作

- 新增「双色」「胶囊」「拼块」三款时钟，默认仍是「经典」。右键时钟可切换主题或显示秒数，设置里可预览四种样式。支持系统的「减少动态效果」。
- 右键起始页、常用网站或设置页，可直接使用相关操作。按住 Shift 再右键可打开浏览器菜单。在设置页按 Esc 先关闭菜单或对话框，再返回起始页。
- 打开新标签页时优先显示缓存的壁纸。大图解码完成后在原位替换预览，减少闪烁。

### Site completion

- Start typing as soon as a new tab opens. If your top sites load a moment later, completion catches up without undoing a deletion, paste, cursor move or change of focus.
- Full hostnames take priority, but you can also type the start of the main domain. For example, `d` can complete to `deepseek.com`. The suggestion shows `chat.deepseek.com` and Enter opens the original URL. Typing `deepseek.com` in full keeps that address.
- When neither top sites nor pinned sites match, completion can use local bookmarks if bookmark suggestions are on. It still requires permission to read your most visited sites. No new permissions.

### Clock and navigation

- Three new clock styles join the default Classic style. Right-click the clock to switch styles or toggle seconds. Preview all four in Settings. Animations respect reduced motion.
- Right-click the start page, a top site or Settings for shortcuts. Shift-right-click opens the browser menu. In Settings, Esc closes menus and dialogs before taking you back to the start page.
- Cached wallpaper appears first. Large images replace their previews in place once decoded to reduce flicker.

## 1.4.0 · 2026-12-15

### 欢迎页

- 欢迎页把这几版的新功能都放了进去，第一次用就能看到、就能打开：
  - 第三步多了「常用网站」：「根据浏览记录推荐」（用浏览器里最常访问的网站）和「显示几行」。
  - 新增第五步「还没打完，要找的就出来了」：补全常去的网站、计算与货币换算、英文自动翻译、书签联想、搜索联想、记住搜过的词；Chrome 和 Edge 里还有「打开新标签页时聚焦搜索框」。
- 在欢迎页里打开「根据浏览记录推荐」或「补全常去的网站」时，和设置里一样：浏览器会先请你允许读取最常访问列表，另一项还关着就提议一起打开。
- 第一步的隐私说明加了一句：常用网站推荐和网址补全要你允许后，才会在本机读取浏览器的最常访问列表。

### 从旧版本更新

- 已经用过欢迎页的人看不到新的那几步，所以起始页的搜索框上方会出现「新功能：补全常去的网站、推荐常用网站」提示。点「看看」打开一个小窗口，里面就是这几项的开关：根据浏览记录推荐、显示几行、补全常去的网站，Chrome 和 Edge 里还有打开新标签页时聚焦搜索框。
- 只在没聚焦搜索框时显示，不挡面板；窗口太矮放不下时不显示。点开看过（「知道了」或按 Esc）或点 × 之后就不再出现；设置会同步，别的设备上也不再出现。新装的人走完欢迎页就算看过。

### 修复

- 在设置里删除全部数据后，已经打开的起始页会重新弹出欢迎页，这时点「下一步」可能直接把它关掉。

这一版没有新增权限，数据的处理方式也没变。如果你是从 1.2.0 直接更新，下面 1.3.0 的改动也都包含在内。

### Welcome

- The welcome screens now include the features added in recent versions, so you can find and turn them on from the start:
  - Step 3 adds Top sites: “Suggest from browsing history” (your browser’s most visited sites) and how many rows to show.
  - A new step 5, “Find it before you finish typing”, covers site completion, the calculator and currency conversion, English translation, bookmark and search suggestions, and remembering your searches, plus “Focus the search box in new tabs” in Chrome and Edge.
- Turning on “Suggest from browsing history” or “Complete sites you visit often” in the welcome screens works as in Settings: your browser asks you to allow reading the most visited list, and if the other option is off you’re offered to turn it on too.
- The privacy note on the first screen adds that top site suggestions and address completion read your browser’s most visited list on your device, and only after you allow it.

### Updating from an earlier version

- If you already went through the welcome screens, you won’t see the new steps, so the start page shows a notice above the search box: “New: site completion and top sites from your history”. “Take a look” opens a small window with the switches for these features: suggest from browsing history, rows, complete sites you visit often, and (in Chrome and Edge) focus the search box in new tabs.
- It shows only while the search box isn’t focused, so it never covers the panels, and it stays hidden when the window is too short. Once you’ve opened it (“Got it” or Esc) or dismissed it (×), it doesn’t come back, on your other devices either, since settings sync. New users who finish the welcome screens count as having seen it.

### Fixes

- After deleting all data in Settings, a start page that was already open shows the welcome screens again, and “Next” could close them straight away.

No new permissions, and no change in how data is handled. If you update straight from 1.2.0, everything in 1.3.0 below is included.

## 1.3.0 · 2026-12-15

### 新功能

- **打开新标签页时聚焦搜索框**（Chrome 和 Edge）：在「设置 › 搜索 › 搜索框」里打开，默认关闭。新标签页一打开，光标就在搜索框里，直接打字就能搜；页面仍是平时安静的样子，开始打字、点一下搜索框或按 `/` 才展开，切到别的标签页再回来也不会自己展开。
  - 浏览器打开新标签页时会把光标放在地址栏，扩展没有接口拿回来。打开这一项后，起始页会自己重新载入一次（不新增历史记录），浏览器就把焦点交给页面。
  - 代价：起始页多载入一次；地址栏显示起始页的网址，而不是空白；新标签页刚出现的那一瞬间按下的键仍会进地址栏。
  - Firefox 不支持（换网址后焦点仍在地址栏），设置里不显示这一项。
- **常用网站来自浏览器的「最常访问」列表**：打开「根据浏览记录推荐」并允许一次，马上就能看到常去的网站，不用再从起始页一点点攒访问记录。
- **像地址栏一样补全常去的网站**：输入网址开头的几个字母（比如「b」），搜索框就补成最常访问的匹配网站（「bilibili.com」），补上的部分是选中的，按回车直接打开；继续输入会接着补全，退格或 Esc 撤销。网站来自常用网站（浏览器的最常访问列表和你固定的网站）。和「根据浏览记录推荐」共用读取最常访问列表的权限：打开其中一项时，另一项还关着就会提议一起打开。用中文输入法打字母也能补全（字母上屏之后）。可以在「设置 › 搜索 › 搜索框」里关掉。
- **常用网站显示几行**：在「设置 › 面板 › 常用网站」里选 1–4 行，默认一行。

### 改进

- 搜过的词在搜索建议里最多两条，同时有匹配的书签时只留一条，搜索引擎的建议不会再被挤到下面。
- 搜索建议里选中和悬停的高亮留在搜索框内侧，是圆角（和菜单一样）；列表滚动、选到最后一行时，高亮也不会再戳出搜索框的圆角。
- 「不再推荐」的网站可以撤销，也可以在「设置 › 面板 › 常用网站」里一次恢复。
- Firefox：推荐的常用网站显示网站图标。
- 「搜索记录」移到「设置 › 搜索」。

### 隐私

- 新增**可选**权限 `topSites`（读取浏览器最常访问的网站列表）。只有打开「根据浏览记录推荐」、并在浏览器的提示里同意后才会获得；关闭推荐或删除全部数据时交还。已经安装的用户更新时不会被要求新权限，扩展也不会因此被停用。
- 不再记录从起始页打开的网站。旧版本留下的这类记录，更新后第一次打开起始页时删除；搜过的词仍然只保存在本机。
- [隐私政策](https://externalst.6cp.top/privacy-policy.html)已更新（生效日期 2026 年 12 月 15 日）。

### 安装

[Chrome 应用商店](https://chromewebstore.google.com/detail/externalst/ammloobfgledalmfcfolgmeoeghallii) · [Microsoft Edge 加载项](https://microsoftedge.microsoft.com/addons/detail/externalst/kncmlffplfgmiagpeppgljhacphanepm) · [Firefox 附加组件](https://addons.mozilla.org/firefox/addon/externalst/)

---

### New

- **Focus the search box in new tabs** (Chrome and Edge): turn it on in Settings › Search › Search box. It’s off by default. When a new tab opens, the cursor is already in the search box, so you can just start typing. The page stays calm: it only opens up when you type, click the search box or press `/`, and it doesn’t open up by itself when you come back from another tab.
  - Browsers put the cursor in the address bar when they open a new tab, and extensions have no way to take it back. With this option on, the start page reloads itself once (without adding to your history), and the browser then gives the page focus.
  - The cost: the start page loads twice; the address bar shows the start page’s address instead of staying empty; and keys you press in the instant before the reload still go to the address bar.
  - Not available in Firefox (focus stays in the address bar), so the option is hidden there.
- **Top sites from your browser’s most visited list**: turn on “Suggest from browsing history” and allow it once, and your frequent sites show up right away, instead of building up from visits started on the start page.
- **Address-bar-style site completion**: type the first few letters of a site (say “b”) and the search box completes it to your most visited match (“bilibili.com”), with the completed part selected. Press Enter to open it; keep typing to refine, or press Backspace or Esc to undo. Sites come from your top sites (the browser’s most visited list and the sites you pin). It shares the permission to read the most visited list with “Suggest from browsing history”: when you turn one on while the other is off, you’re offered to turn both on. It also works when you type letters with a Chinese input method (once the letters are committed). You can turn it off in Settings › Search › Search box.
- **Rows of top sites**: choose 1–4 rows in Settings › Panels › Top sites. The default is one row.

### Improved

- At most two of your past searches appear in suggestions, or one when bookmarks match too, so the search engine’s suggestions are never pushed out of view.
- The highlight on the selected or hovered suggestion now sits inside the search box with rounded corners, like in menus. When the list scrolls and you select the last row, it no longer pokes out past the search box’s rounded corners.
- Hiding a suggested site can be undone, and Settings › Panels › Top sites can bring back all hidden sites at once.
- Firefox: suggested top sites show site icons.
- “Search history” has moved to Settings › Search.

### Privacy

- New **optional** permission `topSites` (read your browser’s list of most visited sites). The extension only gets it after you turn on “Suggest from browsing history” and agree in your browser’s prompt, and gives it back when you turn that off or delete all data. Existing users aren’t asked for a new permission when updating, and the extension isn’t disabled by the update.
- Sites opened from the start page are no longer recorded. Records left by earlier versions are deleted the first time the start page opens after the update. Your past searches still stay on your device only.
- The [privacy policy](https://externalst.6cp.top/privacy-policy.html) has been updated (effective December 15, 2026).

## 1.2.0

提交到 Chrome 应用商店、Microsoft Edge 加载项和 Firefox 附加组件的版本。
The version submitted to the Chrome Web Store, Microsoft Edge Add-ons and Firefox Add-ons.
