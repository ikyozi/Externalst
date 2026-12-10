// 安装后立即打开一个新标签页，起始页会显示欢迎页，让用户决定各项功能的开关。
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.create({});
  }
});
