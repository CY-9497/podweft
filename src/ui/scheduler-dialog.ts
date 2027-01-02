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
    const reviewNote = ref('')
    async function showReview() {
      loading.value = true
      const entry = await ask('schedulerReviewEntry', { rev: plan.rev }).catch(() => null)
      loading.value = false
      if (!entry) {
        failed.value = true
        return
      }
      reviewNote.value =
        ui(
          '仅为当前事项核验已有回执。请在原负责人会话中使用插件随附的 rd.cjs（路径见末行），先用 next 核对事项和在途岗位，再核对原消息及实际交付。仅在确认成果且岗位已停操后，沿用原 job、ref 和对应 receipt 执行一次 act review。通用业务审核单若明确打回，传 completed=true、confirmed=true、reviewed=true 和 result=FAIL，写明依据。已核验、证据不足或状态不符时停止并说明。不要重派、补发、替换共享文件或跳过人工确认。',
          'Verify only the existing receipt for this item. In the original lead chat, use the bundled rd.cjs below. Check next, the assignment and the actual work. Only after verifying the result and that work has stopped, run act review once with the original job, ref and matching receipt. For a general workflow rejection, use completed=true, confirmed=true, reviewed=true and result=FAIL with the reason. Stop if already reviewed, uncertain or stale. Do not resend, replace shared files or skip approvals.',
        ) +
        '\n' +
        JSON.stringify(entry)
    }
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
        name === 'scripts/engine.cjs' && plan.conflicts.includes(name)
          ? h(
              'p',
              { class: 'startWarn' },
              ui(
                '内置版本已支持业务打回和复审。若本机仅为此打过补丁，请核实差异后在空闲时恢复此文件。其他定制请先保留。',
                'The bundled engine supports rejection and re-review. If this is the only local patch, compare and restore this file when idle. Preserve other changes first.',
              ),
            )
          : null,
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
        plan.canReviewWithBundle
          ? h('div', { class: 'stack rule' }, [
              h('b', ui('旧版回执核验受阻？', 'Receipt blocked by an older scheduler?')),
              h(
                'p',
                ui(
                  '可将下方指引复制给原负责人会话，单独使用新版脚本核验。此处不会发送消息或更改共享引擎。',
                  'Copy these instructions to the original lead chat to use the bundled scheduler. This panel sends nothing and leaves the shared engine in place.',
                ),
              ),
              reviewNote.value
                ? h('textarea', {
                    readonly: true,
                    rows: 6,
                    'aria-label': ui('原会话核验指引', 'Review instructions'),
                    value: reviewNote.value,
                    onFocus: (e: FocusEvent) => (e.target as HTMLTextAreaElement).select(),
                  })
                : button(ui('查看原会话核验指引', 'Show review instructions'), showReview, 'tiny'),
            ])
          : null,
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
