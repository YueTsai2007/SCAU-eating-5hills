const motion = require('../../utils/motion');

Component({
  options: {
    pureDataPattern: /^_/,
    multipleSlots: true,
    styleIsolation: 'apply-shared'
  },

  properties: {
    show: { type: Boolean, value: false },
    leaving: { type: Boolean, value: false },
    aboveTab: { type: Boolean, value: true },
    keyboardHeight: { type: Number, value: 0 },
    noGlass: { type: Boolean, value: false }
  },

  data: {
    innerScrollTop: 0,
    _exitTimer: 0
  },

  observers: {
    show(open) {
      if (!open && this.data.innerScrollTop) this.setData({ innerScrollTop: 0 });
    }
  },

  methods: {
    noop() {},

    onMaskTap() {
      this.triggerEvent('close');
    },

    onInnerScroll(e) {
      const top = (e.detail && e.detail.scrollTop) || 0;
      if (top !== this.data.innerScrollTop) this.setData({ innerScrollTop: top });
    },

    onWxsDismiss() {
      this.triggerEvent('close');
    },

    playClose(done) {
      motion.playExit(this, 'leaving', '_exitTimer', done);
    }
  }
});
