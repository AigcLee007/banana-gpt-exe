import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Workbench } from '../../src/workbench/Workbench'
import { Icon } from '../../src/workbench/Icon'
import brand from '../../src/workbench/brand.svg'
import art from '../../docs/superpowers/specs/2026-12-23-workbench/yunxiu-art.svg'
import tin from '../../docs/superpowers/specs/2026-12-23-workbench/yunxiu-tin.svg'
import leaf from '../../docs/superpowers/specs/2026-12-23-workbench/spring-leaf.svg'

function Scene() {
  const [prompt, setPrompt] = useState('')
  const [ready, setReady] = useState(false)
  async function loaded() {
    await Promise.all(Array.from(document.images, (img) => img.decode()))
    await document.fonts.ready
    requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)))
  }
  return (
    <Workbench
      prompt={prompt}
      setPrompt={setPrompt}
      ready={ready}
      theme={new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light'}
      project="云岫茶社"
      title="春茶官网设计与开发"
      branch="main"
      changes={3}
      models={['GPT-6.1 Sol', 'GPT-6 Astra', 'Claude Opus', 'Claude Sonnet', 'Gemini Pro', 'Gemini Flash']}
      status={{
        browser: '本地预览运行中',
        changes: '待审阅的本地改动',
        terminal: '项目测试全部通过',
        library: '已保存至项目素材库',
      }}
      onSettings={() => {}}
      onLegacy={() => {}}
      onContinue={() => {}}
      decorations={
        <>
          <div className="ats-win" aria-hidden="true">
            <Icon name="min" />
            <Icon name="max" />
            <Icon name="close" />
          </div>
        </>
      }
      profile={
        <>
          <span className="ats-head">L</span>
          <div>
            Lee Aigc
            <small>
              <b></b>API 已连接
            </small>
          </div>
        </>
      }
      projects={
        <>
          <div className="ats-label">
            项目
            <button className="ats-icon" aria-label="添加项目">
              <Icon name="plus" />
            </button>
          </div>
          <button className="ats-n ats-group">
            <Icon name="fopen" />
            云岫茶社
            <Icon name="down" />
          </button>
          <div className="ats-pages">
            <button aria-current="page">
              <span></span>春茶官网设计与开发
            </button>
            <button>春茶包装视觉</button>
            <button>上新宣传短片</button>
          </div>
          <button className="ats-n ats-group">
            <Icon name="folder" />
            电商主图设计
            <Icon name="right" />
          </button>
          <button className="ats-n ats-group">
            <Icon name="folder" />
            个人作品集
            <Icon name="right" />
          </button>
          <div className="ats-recents">
            <div className="ats-label">最近任务</div>
            <button className="ats-n">整理上月销售数据</button>
            <button className="ats-n">小红书选题策划</button>
            <button className="ats-n">批量处理商品图片</button>
          </div>
        </>
      }
      timeline={
        <>
          <div className="ats-prompt" data-wb="prompt">
            帮我为云岫茶社做一个春茶上新官网。生成主视觉、产品图和一段 5
            秒的宣传视频，接入首页后用浏览器检查一下效果。
          </div>
          <div className="ats-assistant" data-wb="assistant">
            <img className="ats-mark" src={brand} alt="" />
            <strong>艾特智绘</strong>
            <span>用时 2 分 18 秒</span>
          </div>
          <div className="ats-answer">我用青绿山水做主视觉，搭配暖白底色和松绿色的宋体标题。</div>
          <div className="ats-actions" data-wb="actions">
            <button className="ats-run">
              <Icon name="file" />
              已读取品牌资料与项目文件<span>4 个文件</span>
              <Icon name="right" />
            </button>
            <button className="ats-run">
              <Icon name="spark" />
              已生成创意素材<span>2 张图片 · 1 段视频</span>
              <Icon name="right" />
            </button>
            <div className="ats-strip" data-wb="strip">
              <button aria-label="查看主视觉">
                <img alt="" src={art} />
              </button>
              <button aria-label="查看产品图">
                <img alt="" src={tin} />
              </button>
              <button aria-label="查看春茶短片分镜">
                <img alt="" src={leaf} />
                <b>
                  <Icon name="play" />
                </b>
                <span>0:05</span>
              </button>
            </div>
            <button className="ats-run">
              <Icon name="code" />
              已修改 3 个文件<span className="ats-plus">+128</span>
              <span className="ats-minus">−16</span>
              <Icon name="right" />
            </button>
            <button className="ats-run">
              <Icon name="term" />
              已运行项目测试
              <span className="ats-ok">
                <Icon name="check" />
                12 项通过
              </span>
              <Icon name="right" />
            </button>
            <button className="ats-run">
              <Icon name="globe" />
              已完成浏览器检查<span>桌面端 · 移动端</span>
              <Icon name="right" />
            </button>
          </div>
          <div className="ats-answer ats-end">
            春茶首页已完成，主视觉、产品图和视频都已接入。桌面和手机端预览正常，项目保存在本地，还没有发布。
          </div>
          <div className="ats-response">
            <button className="ats-icon" aria-label="复制回复">
              <Icon name="copy" />
            </button>
            <button className="ats-icon" aria-label="喜欢">
              <Icon name="like" />
            </button>
            <button className="ats-icon" aria-label="不喜欢">
              <Icon name="dislike" />
            </button>
            <button className="ats-icon" aria-label="重新生成">
              <Icon name="refresh" />
            </button>
          </div>
        </>
      }
      panels={{
        browser: (
          <>
            <div className="ats-toolbar" data-wb="toolbar">
              <button className="ats-icon" aria-label="后退">
                <Icon name="left" />
              </button>
              <button className="ats-icon" aria-label="前进">
                <Icon name="right" />
              </button>
              <button className="ats-icon" aria-label="刷新">
                <Icon name="refresh" />
              </button>
              <div className="ats-url">
                <Icon name="globe" />
                localhost:5173
              </div>
              <button className="ats-icon" aria-label="桌面预览" aria-pressed="true">
                <Icon name="monitor" />
              </button>
              <button className="ats-icon" aria-label="手机预览" aria-pressed="false">
                <Icon name="phone" />
              </button>
              <button className="ats-icon" aria-label="大图预览">
                <Icon name="out" />
              </button>
            </div>
            <iframe
              title="云岫茶社"
              data-wb-preview
              src="./preview.html"
              onLoad={loaded}
              style={{ border: 0, flex: 1, width: '100%' }}
            />
          </>
        ),
        changes: (
          <>
            <div className="ats-extraTitle">
              文件变更 <span className="ats-plus">+128</span>
              <span className="ats-minus">−16</span>
            </div>
            <div className="ats-file">
              <Icon name="file" />
              src / Home.tsx<span className="ats-plus">+46</span>
              <span className="ats-minus">−10</span>
            </div>
            <div className="ats-diff" data-wb="diff">
              <div>{"  <main className=\"home\">"}</div>
              <div>{"−   <h1>春季新品</h1>"}</div>
              <div>{"+   <Hero image={springCover}>"}</div>
              <div>{"+     <h1>雾起，茶醒。</h1>"}</div>
              <div>{"+     <Film src={springFilm} />"}</div>
              <div>{"+   </Hero>"}</div>
              <div>{"+   <Collection name=\"一盏春山\" />"}</div>
              <div>{"  </main>"}</div>
            </div>
            <div className="ats-file">
              <Icon name="file" />
              src / home.css<span className="ats-plus">+64</span>
              <span className="ats-minus">−6</span>
            </div>
            <div className="ats-file">
              <Icon name="file" />
              src / home.test.tsx<span className="ats-plus">+18</span>
            </div>
          </>
        ),
        terminal: (
          <>
            <div className="ats-extraTitle">
              <Icon name="term" />
              yunxiu-web
            </div>
            <div className="ats-shell">
              <strong>PS &gt; npm test</strong>
              <br />
              <br />
              <span>✓</span> Home.test.tsx (8 tests)
              <br />
              <span>✓</span> Film.test.tsx (4 tests)
              <br />
              <br />
              Test Files &nbsp; <span>2 passed</span> (2)
              <br />
              Tests &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <span>12 passed</span> (12)
              <br />
              <br />
              <strong>PS &gt; npm run dev</strong>
              <br />
              <br />
              Local &nbsp; http://localhost:5173/
              <br />
              <br />
              <span>✓</span> Desktop · 1440 × 900
              <br />
              <span>✓</span> Mobile · 390 × 844
            </div>
          </>
        ),
        library: (
          <>
            <div className="ats-extraTitle">项目素材</div>
            <div className="ats-assets">
              <button>
                <img alt="" src={art} />
                山间春色 · 首页主视觉
              </button>
              <button>
                <img alt="" src={tin} />
                云岫茶社 · 产品图
              </button>
              <button>
                <img alt="" src={leaf} />
                春茶上新 · 短片 0:05
              </button>
            </div>
          </>
        ),
      }}
    />
  )
}
createRoot(document.getElementById('root')!).render(<Scene />)
