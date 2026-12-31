// Stands in for YouTube's player script. Time runs, nothing is fetched.
window.YT = { Player: class {
  constructor(el, o) {
    this.o = o; this.t0 = Date.now(); this.state = 1; this.frame = document.createElement('iframe'); el.replaceWith(this.frame);
    window.__yt = this; setTimeout(() => { o.events.onReady({ target: this }); o.events.onStateChange({ data: 1 }); }, 30);
  }
  getPlaylist() { return this.o.playerVars?.list ? ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'] : null; } cuePlaylist() {}
  getIframe() { return this.frame; } playVideo() { this.state = 1; } pauseVideo() { this.state = 2; } setVolume(v) { this.v = v; } seekTo() {}
  getCurrentTime() { return (Date.now() - this.t0) / 1000; } getDuration() { return 200; } getPlayerState() { return this.state; } loadVideoById(id) { this.o.videoId = id; this.t0 = Date.now(); } destroy() { this.frame.remove(); }
} };
window.onYouTubeIframeAPIReady?.();
