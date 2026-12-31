import { defineComponent, h, ref, type PropType } from 'vue'
import type { SyncPlan, SchedulerContent } from '../../host/scheduler-sync'
import { msg, ui } from './i18n'
import { versionTag } from './scheduler-status'
import { SchedulerDiff } from './scheduler-diff'
import { schedulerFileLabels } from './guides'
import { ask, B, chip } from '../shared'

function fileName(name: string) {
  const label = schedulerFileLabels[name]
  return h('div', { class: 'syncFileName' }, label ? [h('b', msg(label)), h('small', name)] : [h('b', name)])
}
export const SchedulerDialog = defineComponent({
  props: {
    plan: { type: Object as PropType<SyncPlan>, required: true },
    owner: Object as PropType<{ label: string; index: number }>,
    pending: Boolean,
    reset: { type: Function as PropType<(name: string) => void>, required: true },
  },
  setup(props) {
    const plan = props.plan
    const selection = ref<{ name: string; content: SchedulerContent } | null>(null)
    const loading = ref(false),
      confirm = ref(false),
      failed = ref(false)
    const button = (label: string, action: () => void, cls = 'tiny') =>
      h('button', { class: cls, disabled: loading.value, onClick: action }, label)
    async function open(name: string) {
      loading.value = true
      const content = await ask('schedulerFile', { name, rev: plan.rev }).catch(() => null)
      loading.value = false
      if (content) selection.value = { name, content }
      else failed.value = true
    }
    function fileView(name: string, content: SchedulerContent) {
      if (confirm.value)
        return [
          fileName(name),
          h(
            'p',
            msg('恢复会用插件内置版本覆盖这一个本机共享文件。所有挂载它的团队都会受影响，其他文件保持不变。'),
          ),
          h('div', { class: 'endrow' }, [
            button(msg('取消'), () => (confirm.value = false)),
            button(msg('确认恢复'), () => props.reset(name), 'bad'),
          ]),
        ]
      const scriptGroup =
        name.startsWith('scripts/') &&
        plan.files.some((f) => f.name !== name && f.name.startsWith('scripts/'))
      return [
        h('div', { class: 'bar' }, [fileName(name), button(msg('返回'), () => (selection.value = null))]),
        h(SchedulerDiff, { content }),
        content.local === null
          ? null
          : plan.busy || props.pending
            ? h('small', msg('当前任务或待同步安排结束后才能恢复。'))
            : scriptGroup
              ? h('small', msg('多份脚本同时存在差异，请先核对整组版本。'))
              : h('div', { class: 'endrow' }, [
                  button(msg('恢复此文件'), () => (confirm.value = true), 'bad tiny'),
                ]),
      ]
    }
    function overview() {
      const uninstalled = plan.blocked && plan.files.every((f) => f.action === 'add')
      const canSync =
        !props.pending && !plan.blocked && plan.files.some((f) => f.action === 'update' || f.action === 'add')
      const note = props.pending
        ? '当前任务或待同步安排结束后才能恢复。'
        : uninstalled
          ? '指南、脚本和参考文档可一起安装，无需先绑定 Bot。'
          : plan.blocked
            ? '本机脚本包含未识别的改动或有文件无法核对。请先手动核对，本次不会写入。'
            : canSync
              ? '保留本机定制，只有标为可更新或未安装的文件会写入共享目录。'
              : plan.conflicts.length
                ? '更新冲突的文件会保留，请先对比两份内容。'
                : plan.files.length
                  ? '仅本机定制内容不同，无需更新。'
                  : '已是最新'
      return [
        h('p', [
          plan.files.length && plan.files.every((f) => f.name.startsWith('references/'))
            ? msg('以下文档都是这个 Skill 的参考资料。') + ' '
            : null,
          msg(note),
        ]),
        uninstalled && !props.pending && !plan.busy
          ? B(ui('安装完整调度器', 'Install scheduler bundle'), 'installScheduler', 'primary')
          : null,
        ...plan.files.map((f) => {
          const tag = versionTag(
            plan.conflicts.includes(f.name)
              ? 'conflict'
              : f.action === 'keep'
                ? 'custom'
                : f.action === 'check'
                  ? 'unknown'
                  : f.action === 'add'
                    ? 'missing'
                    : 'update',
          )
          return h('div', { class: 'syncFile' }, [
            fileName(f.name),
            chip(tag.text, tag.tone),
            f.action === 'check' ? null : button(msg('对比版本'), () => open(f.name)),
          ])
        }),
        canSync && plan.busy
          ? h(
              'p',
              { class: 'startWarn' },
              msg(
                '任务仍在执行或交接。可等所有团队空闲后同步本次清单。文件或目标版本变化时暂停，重启后保留安排。',
              ),
            )
          : null,
        canSync
          ? h('div', { class: 'endrow' }, [
              B(msg('取消'), 'close'),
              B(
                msg(plan.busy ? '空闲后同步' : '同步调度器'),
                'schedulerApply:' + plan.rev + (plan.busy ? ':idle' : ''),
                'primary',
              ),
            ])
          : null,
      ]
    }
    return () =>
      h('section', { class: 'syncReview' }, [
        h('div', { class: 'syncOwner' }, [
          h('div', [
            h('small', msg('所属 Skill')),
            h('b', props.owner?.label ?? 'rd-orchestrator'),
            h('small', { class: 'syncPath', title: '~/.agents/skills/rd-orchestrator' }, 'rd-orchestrator'),
          ]),
          props.owner && !confirm.value ? B(msg('查看 Skill'), 'skill:' + props.owner.index, 'tiny') : null,
        ]),
        failed.value
          ? [h('p', msg('内容已在其他窗口改变，请保留修改并刷新后再试。'))]
          : selection.value
            ? fileView(selection.value.name, selection.value.content)
            : overview(),
      ])
  },
})
