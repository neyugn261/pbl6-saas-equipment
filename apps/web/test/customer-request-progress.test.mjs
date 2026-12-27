import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

function progress(status, type, allowedActions = []) {
  const h = hooks(), tab = webTab()
  const {CustomerRequestProgress} = tab.load('features/workspace/CustomerRequestProgress.tsx', {
    'react/jsx-runtime': h.jsx,
    'lucide-react': {Check:'check',CircleStop:'stop'},
    './service-detail-data': tab.load('features/workspace/service-detail-data.ts'),
  })
  const tree = h.render(CustomerRequestProgress, {
    request: {status,type,allowedActions}, onReply:()=> 'reply', onEstimate:()=> 'estimate',
  })
  return {steps:nodes(tree,n=>n.type==='li'), buttons:nodes(tree,n=>n.type==='button')}
}

for (const type of ['REPAIR','MAINTENANCE']) {
  test(type+' shows only relevant actions while waiting',()=>{
    assert.equal(progress('AWAITING_INFO',type).buttons.length,0)
    assert.equal(progress('AWAITING_INFO',type,['add-comment']).buttons.length,0)
    assert.equal(progress('AWAITING_INFO',type,['submit-info']).buttons[0].props.onClick(),'reply')
    assert.equal(progress('AWAITING_CUSTOMER_APPROVAL',type).buttons[0].props.onClick(),'estimate')
    assert.equal(progress('NEW',type,['add-comment']).buttons.length,0)
  })
  test(type+' distinguishes progress, completion and stopped requests',()=>{
    for(const status of ['NEW','REVIEWING','AWAITING_INFO','COST_REJECTED','AWAITING_CUSTOMER_APPROVAL','ACCEPTED','PROCESSING','RESOLVED','CLOSED']){
      const {steps}=progress(status,type)
      assert.equal(steps.length,5)
      assert.equal(steps.filter(s=>s.props['aria-current']==='step').length,1)
      assert.equal(steps.every(s=>s.props['data-state']==='done'),status==='CLOSED')
    }
    for(const status of ['CANCELLED','REJECTED']){
      const {steps}=progress(status,type)
      assert.equal(steps.length,2)
      assert.equal(steps[1].props['data-state'],'stopped')
    }
  })
}
