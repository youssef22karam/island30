    if(active==='Bow'){tp.set(p.x+fx*13+rx*5,p.y+2.3+.3*hs,p.z+fz*13+rz*5);lk.set(p.x,p.y+1.5,p.z);}
    else if(active==='Waterline'){tp.set(p.x+rx*(16+hs),p.y+1.4+.3*hs,p.z+rz*(16+hs));lk.set(p.x,p.y+1.2,p.z);}
    else if(active==='Drone'){tp.set(p.x-fx*24+rx*13,p.y+22+hs*1.4,p.z-fz*24+rz*13);lk.set(p.x+fx*10,p.y,p.z+fz*10);}
    else {const a=h+.38+(options.getYaw()-externalState.heading)*.65;tp.set(p.x+Math.sin(a)*23,p.y+7+hs*.65,p.z+Math.cos(a)*23);lk.set(p.x+fx*5,p.y+1.7,p.z+fz*5);}
    tp.y=Math.max(tp.y,options.getField().heightAt(tp.x,tp.z)+1.4,p.y+.8);
    if(!cameraReady){cp.copy(tp);cameraReady=true;}
    cp.lerp(tp,1-Math.exp(-dt*(mode==='Cinematic'?1.6:4.5)));
    camera.position.copy(cp);camera.lookAt(lk);
  }
  let externalState={heading:0};
  function update(dt,t,state){
    hasSailed=true;idleTime=0;sPts.visible=true;
    dt=Math.min(dt,.05);realTime=t;externalState=state;
    const field=options.getField();
    const inlVal=field.inlAt?field.inlAt(state.x,state.z):(field.isFreshAt(state.x,state.z)?1:0);
    seaFactor=1-sstep(.22,.88,inlVal);inland=seaFactor<.15;storm=U.uStorm.value*seaFactor;
    if(Math.hypot(state.x-lastX,state.z-lastZ)>50){boat.position.set(state.x,field.waterAt(state.x,state.z).level,state.z);boat.heading=-state.heading-Math.PI/2;S.init=false;cameraReady=false;lookRef=null;boat.power=0;throttle=0;helmRudder=0;ST.cap=0;}
    keys.clear();
    for(const [code,value] of [['KeyW','up'],['ArrowUp','up'],['KeyS','down'],['ArrowDown','down'],['KeyA','left'],['ArrowLeft','left'],['KeyD','right'],['ArrowRight','right'],['Space','stop']])if(options.keys.has(code))keys.add(value);
    const inp=options.getInput?options.getInput():null;
    const stickSteer=inp&&Math.abs(inp.mx)>.08?-inp.mx:0;
    const stickThr=inp&&Math.abs(inp.my)>.12?inp.my:0;
    if(keys.has('stop'))throttle=0;
    const steering=ST.cap?0:clamp(((keys.has('left')?1:0)-(keys.has('right')?1:0))+stickSteer,-1,1);
    // Throttle lever: hold to speed up or slow down and it stays where you leave it.
    // Crossing neutral needs a fresh press, so braking to a stop never slips into reverse.
    const leverUp=keys.has('up')&&!keys.has('down'),leverDown=keys.has('down')&&!keys.has('up');
    if(ST.cap){throttle=0;leverLatch=0;}
    else if(leverUp){if(throttle<0){throttle=Math.min(0,throttle+7*dt);if(throttle===0)leverLatch=1;}else if(leverLatch!==1)throttle=Math.min(8,throttle+(throttle<3?4.4:3)*dt);}
    else if(leverDown){if(throttle>0){throttle=Math.max(0,throttle-6.5*dt);if(throttle===0)leverLatch=-1;}else if(leverLatch!==-1)throttle=Math.max(-3,throttle-2.6*dt);}
    else if(stickThr!==0){throttle=clamp(throttle+stickThr*5.2*dt,-3,8);leverLatch=0;}
    else leverLatch=0;
    // The hull answers the lever with some weight: quick at first, easing into the new speed.
    const leverGap=throttle-boat.power;
    boat.power+=Math.sign(leverGap)*Math.min(Math.abs(leverGap),(.85+Math.abs(leverGap)*1.9)*dt);
    helmRudder+=(steering-helmRudder)*(1-Math.exp(-dt*6));
    const turn=helmRudder*1.15*Math.min(1,.18+Math.abs(boat.power)/3.4)*dt*(boat.power>=0?1:-1);
    boat.heading+=turn;yaw+=(turn/Math.max(dt,.001)-yaw)*(1-Math.exp(-dt*8));ST.lean+=(steering-ST.lean)*(1-Math.exp(-dt/.3));
    boat.speed=boat.power;
    const minDraft=.45;
    const stepLen=boat.speed*dt;
    const dx=-Math.sin(boat.heading)*stepLen,dz=-Math.cos(boat.heading)*stepLen;
    const nx=boat.position.x+dx,nz=boat.position.z+dz;
    const curDepth=field.waterAt(boat.position.x,boat.position.z).depth;
    const nextDepth=field.waterAt(nx,nz).depth;
    if(nextDepth>minDraft||(nextDepth>curDepth&&nextDepth>.18)){
      boat.position.x=nx;boat.position.z=nz;
    }else{
      // Multi-angle curved bank gliding so the hull slides effortlessly along river bends & sandbars
      let moved=false;
      for(const ang of [.38,-.38,.78,-.78,1.18,-1.18]){
        const ca=Math.cos(ang),sa=Math.sin(ang);
        const scale=Math.max(.35,Math.cos(ang));
        const tx=boat.position.x+(dx*ca-dz*sa)*scale;
        const tz=boat.position.z+(dx*sa+dz*ca)*scale;
        const td=field.waterAt(tx,tz).depth;
        if(td>minDraft||(td>curDepth+.05&&td>.2)){
          boat.position.x=tx;boat.position.z=tz;
          boat.heading-=ang*Math.sign(boat.speed||1)*Math.min(1,dt*3.2);
          boat.power*=Math.exp(-dt*1.1);
          moved=true;
          break;
        }
      }
      if(!moved){
        // Gently nudge toward deeper water along local bathymetry gradient
        const dP=field.waterAt(boat.position.x+4,boat.position.z).depth-field.waterAt(boat.position.x-4,boat.position.z).depth;
        const dQ=field.waterAt(boat.position.x,boat.position.z+4).depth-field.waterAt(boat.position.x,boat.position.z-4).depth;
        const gL=Math.hypot(dP,dQ);
        if(gL>.02){
          const push=Math.max(.35,Math.abs(boat.speed)*dt*.65);
          boat.position.x+=(dP/gL)*push;
          boat.position.z+=(dQ/gL)*push;
        }
        boat.speed*=Math.exp(-dt*3.5);
        boat.power*=Math.exp(-dt*3.5);
      }
    }
    floatStep(dt,t);boat.updateMatrixWorld(true);KIT.animate(dt,boat.power,ST.lean);
    nightLights();wakeStep(dt);sprayStep(dt);boatLight();
    original.uSeaWake.value=wkA.texture;original.uSeaWakeBox.value.copy(WU.uWi.value);
    original.uSeaWakeStrength.value=WU.uWk.value;
    state.x=lastX=boat.position.x;state.z=lastZ=boat.position.z;state.heading=-boat.heading-Math.PI/2;state.speed=boat.speed;
    if(mode!=='Chase'&&mode!=='Helm'&&!options.getDrag()&&document.pointerLockElement!==options.el){const look=options.getYaw(),angle=((state.heading-look+Math.PI*3)%(Math.PI*2))-Math.PI;options.setYaw(look+angle*(1-Math.exp(-dt*1.4)));}
    options.onStats(Math.abs(boat.speed)*1.944,((state.heading*180/Math.PI+90)%360+360)%360);
    const lens=mode==='Bridge'||mode==='Helm'?75:58;if(camera.fov!==lens){camera.fov=lens;camera.updateProjectionMatrix();}
    cameras(dt,t);
  }
  function idle(dt,t){
    if(camera.fov!==baseFov){camera.fov=baseFov;camera.updateProjectionMatrix();}
    if(!hasSailed)return;idleTime+=dt;
    const speed=boat.speed,power=boat.power;boat.speed=boat.power=0;
    ST.evt=0;ST.wash=0;ST.sprayE=0;wakeStep(Math.min(dt,.05));sprayStep(Math.min(dt,.05));
    boat.speed=speed;boat.power=power;
    original.uSeaWake.value=wkA.texture;original.uSeaWakeBox.value.copy(WU.uWi.value);original.uBLk.value=0;
    if(idleTime>25){hasSailed=false;sPts.visible=false;original.uSeaWakeStrength.value=0;}
  }
  return {update,idle,setCamera(value){if(value!==mode){mode=value;cameraReady=false;lookRef=null;if(value==='Helm'){helmYaw=0;helmPitch=-.05;}}camera.fov=value==='Bridge'||value==='Helm'?75:58;camera.updateProjectionMatrix();},
    setThrottle(value){throttle=clamp(value,-3,8);},right:rightBoat,
    telemetry(){return {throttle,speed:boat.speed||0,power:boat.power||0,roll:ST.roll,pitch:ST.pitch,capsized:ST.cap!==0,camera:mode,time:realTime};},
    dispose(){options.el?.removeEventListener?.('wheel',onWheel);options.el?.removeEventListener?.('touchmove',onPinch);options.el?.removeEventListener?.('touchend',onPinchEnd);for(const target of [probeRT,wkA,wkB])target.dispose();for(const mat of [pMesh.material,wkMat,sMat,nlBeamM])mat.dispose();pGeo.dispose();sGeo.dispose();nlBeamG.dispose();sunL.removeFromParent();hemi.removeFromParent();sPts.removeFromParent();}
  };
}
