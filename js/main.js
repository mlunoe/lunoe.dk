let globalRoot = null;
let globalTreeLayout = null;
let globalSvgGroup = null;
let globalZoomBehavior = null;
let globalSvgCanvas = null;

const SPECIAL_STYLES = {
  "id-l9xh88dezi": { border: "#a3be8c", strokeWidth: "3px" }, // Michael Lunøe (Green)
  "id-g68lenuonv": { border: "#bf616a", strokeWidth: "3px" }  // Niels Iuel Lunøe (Red)
};

fetch('data/family.json')
  .then(response => response.json())
  .then(data => {

    // --- STEP 1: ISOLATE THE TRUE BLOODLINE DESCENDANTS ---
    const ROOT_ANCESTOR_ID = 'id-518gp6djv4'; // Otto Redtz-Thott

    const bloodlineIds = new Set([ROOT_ANCESTOR_ID]);
    let activeSearchIds = [ROOT_ANCESTOR_ID];

    while (activeSearchIds.length > 0) {
      const nextGenIds = [];
      data.forEach(member => {
        if (activeSearchIds.includes(member.fid) || activeSearchIds.includes(member.mid)) {
          if (!bloodlineIds.has(member.id)) {
            bloodlineIds.add(member.id);
            nextGenIds.push(member.id);
          }
        }
      });
      activeSearchIds = nextGenIds;
    }

    // --- STEP 2: BILATERAL MARRIAGE REGISTRY ---
    const mutualPartnershipMap = {};
    data.forEach(member => {
      if (member.pids && member.pids.length > 0) {
        const declaredPartnerId = member.pids[0];
        mutualPartnershipMap[member.id] = declaredPartnerId;
        mutualPartnershipMap[declaredPartnerId] = member.id;
      }
    });

    // --- STEP 3: MAP IN-LAW IDs TO THEIR BLOODLINE PARTNER IDs ---
    const inLawToBloodlineMap = {};
    data.forEach(member => {
      const isMemberBloodline = bloodlineIds.has(member.id);
      if (!isMemberBloodline) {
        const spouseId = mutualPartnershipMap[member.id];
        if (spouseId && bloodlineIds.has(spouseId)) {
          inLawToBloodlineMap[member.id] = spouseId;
        }
      }
    });

    // --- STEP 4: CONVERT DATA & BUILD COMPOSITE CARDS ---
    const processedNodes = [];
    const processedSpouses = new Set();

    data.forEach(member => {
      if (processedSpouses.has(member.id)) return;
      if (!bloodlineIds.has(member.id) && inLawToBloodlineMap[member.id]) return;

      let displayName = member.name;
      let lifespan = member.death ? `${member.birth}–${member.death}` : `${member.birth}`;

      let rawParentId = member.fid || member.mid || null;
      let parentId = inLawToBloodlineMap[rawParentId] || rawParentId;

      if (member.id === ROOT_ANCESTOR_ID) {
        parentId = null;
      }

      const spouseId = mutualPartnershipMap[member.id];
      const spouse = spouseId ? data.find(d => d.id === spouseId) : null;

      if (spouse) {
        const isMemberBloodline = bloodlineIds.has(member.id);
        const isSpouseBloodline = bloodlineIds.has(spouseId);

        if (isSpouseBloodline && !isMemberBloodline) {
          displayName = `${spouse.name} & ${member.name}`;
          lifespan = `${spouse.birth} / ${member.birth}`;
          let spParent = spouse.fid || spouse.mid || null;
          parentId = inLawToBloodlineMap[spParent] || spParent;
        } else {
          displayName = `${member.name} & ${spouse.name}`;
          lifespan = `${member.birth} / ${spouse.birth}`;
          let mbParent = member.fid || member.mid || null;
          parentId = inLawToBloodlineMap[mbParent] || mbParent;
        }

        processedSpouses.add(member.id);
        processedSpouses.add(spouseId);
      }

      const calculatedWidth = Math.max(200, (displayName.length * 7.5) + 35);

      let borderStyle = "#434c5e";
      let borderWidth = "1px";
      if (SPECIAL_STYLES[member.id]) {
        borderStyle = SPECIAL_STYLES[member.id].border;
        borderWidth = SPECIAL_STYLES[member.id].strokeWidth;
      }

      processedNodes.push({
        id: member.id,
        parentId: parentId,
        name: displayName,
        lifespan: lifespan,
        width: calculatedWidth,
        borderColor: borderStyle,
        borderWidth: borderWidth
      });
    });

    // --- STEP 5: CLEAN UP STRATIFIED ROOTS ---
    processedNodes.forEach(node => {
      if (node.id === ROOT_ANCESTOR_ID) {
        node.parentId = null;
        return;
      }

      const parentExists = processedNodes.some(n => n.id === node.parentId);
      if (!node.parentId || !parentExists) {
        node.parentId = ROOT_ANCESTOR_ID;
      }
    });

    // --- STEP 6: INITIALIZE D3 ENGINE ---
    const stratify = d3.stratify()
      .id(d => d.id)
      .parentId(d => d.parentId);

    globalRoot = stratify(processedNodes);
    globalTreeLayout = d3.tree();

    // --- STEP 7: APPLY THE UNIFIED INITIAL SELECTION RULES FOR NIELS ---
    const TARGET_TARGET_ID = "id-g68lenuonv"; // Niels Iuel Lunøe

    const ancestorIds = new Set();
    const descendantIdsOfTarget = new Set();

    const nielsNode = globalRoot.descendants().find(d => d.id === TARGET_TARGET_ID);

    if (nielsNode) {
      let curr = nielsNode;
      while (curr) {
        ancestorIds.add(curr.id);
        curr = curr.parent;
      }
      nielsNode.descendants().forEach(d => descendantIdsOfTarget.add(d.id));
    }

    globalRoot.descendants().forEach(d => {
      if (d._children) {
        d.children = d._children;
        d._children = null;
      }

      if (d.children) {
        const isAncestorLine = ancestorIds.has(d.id);
        const isDescendantLine = descendantIdsOfTarget.has(d.id);

        if (isAncestorLine || isDescendantLine) {
          if (d.parent && !ancestorIds.has(d.id) && !descendantIdsOfTarget.has(d.id)) {
            d._children = d.children;
            d.children = null;
          }
        } else {
          d._children = d.children;
          d.children = null;
        }
      }
    });

    // --- STEP 8: BUILD SVG CANVAS & INSTANTIATE ZOOM ---
    globalZoomBehavior = d3.zoom().on("zoom", (event) => {
      globalSvgGroup.attr("transform", event.transform);
    });

    globalSvgCanvas = d3.select("#tree")
      .append("svg")
      .attr("width", "100%")
      .attr("height", "100%")
      .call(globalZoomBehavior);

    globalSvgGroup = globalSvgCanvas.append("g");

    // Run layout render
    updateTreeLayout(globalRoot);

    // Focus the camera on Niels right out of the gate!
    if (nielsNode) {
      centerNodeView(nielsNode, 0); // 0ms delay for instant snapping on boot
    }
  })
  .catch(err => console.error("Error creating minimal D3 tree:", err));


// --- STEP 9: RENDER LOOP ---
function updateTreeLayout(source) {
  const visibleNodes = globalRoot.descendants();
  const activeCount = visibleNodes.length;

  const dynamicallyCalculatedHeight = Math.max(window.innerHeight, activeCount * 85);
  const fixedWidthTrack = window.innerWidth + 1400;

  globalTreeLayout.size([dynamicallyCalculatedHeight - 100, fixedWidthTrack]);
  globalTreeLayout(globalRoot);

  const nodesData = globalRoot.descendants();
  const linksData = globalRoot.links();

  const linkSelection = globalSvgGroup.selectAll(".link")
    .data(linksData, d => d.target.id);

  linkSelection.exit().remove();

  const linkEnter = linkSelection.enter()
    .append("path")
    .attr("class", "link");

  linkSelection.merge(linkEnter)
    .transition()
    .duration(400)
    .attr("d", d3.linkHorizontal()
      .x(d => d.y)
      .y(d => d.x)
    );

  const nodeSelection = globalSvgGroup.selectAll(".node")
    .data(nodesData, d => d.id);

  nodeSelection.exit().remove();

  const nodeEnter = nodeSelection.enter()
    .append("g")
    .attr("class", "node")
    .style("cursor", "pointer")
    .on("click", function(event, d) {
      handleNodeSelection(d);
    });

  nodeEnter.append("rect").attr("class", "node-rect").attr("height", 60);
  nodeEnter.append("text").attr("class", "node-text-main").attr("x", 15).attr("y", 26);
  nodeEnter.append("text").attr("class", "node-text-sub").attr("x", 15).attr("y", 46);

  const nodeMerge = nodeSelection.merge(nodeEnter);

  nodeMerge.transition()
    .duration(400)
    .attr("transform", d => `translate(${d.y},${d.x - 30})`);

  nodeMerge.select("rect")
    .attr("width", d => d.data.width)
    .style("stroke", d => d.data.borderColor)
    .style("stroke-width", d => d.data.borderWidth)
    .style("opacity", d => d._children ? 0.6 : 1);

  nodeMerge.select(".node-text-main").text(d => d.data.name);
  nodeMerge.select(".node-text-sub").text(d => d.data.lifespan);
}

// --- STEP 10: RECURSIVE DEEP-EXPAND CONTROLLER ---
function handleNodeSelection(targetNode) {
  if (targetNode.children) {
    targetNode._children = targetNode.children;
    targetNode.children = null;
  } else if (targetNode._children) {
    expandAllDownward(targetNode);
  }

  // Collapse alternative siblings to keep layout clean
  if (targetNode.parent && targetNode.parent.children) {
    targetNode.parent.children.forEach(sib => {
      if (sib.id !== targetNode.id && sib.children) {
        sib._children = sib.children;
        sib.children = null;
      }
    });
  }

  updateTreeLayout(targetNode);

  // Center the view on the clicked node over a 750ms glide transition
  centerNodeView(targetNode, 750);
}

// Recursive helper function to unpack every nested down-branch completely
function expandAllDownward(node) {
  if (node._children) {
    node.children = node._children;
    node._children = null;
  }
  if (node.children) {
    node.children.forEach(expandAllDownward);
  }
}

// --- NEW STEP 11: DYNAMIC FOCUS/CENTERING VIEW CONTROLLER ---
function centerNodeView(targetNode, durationTime = 750) {
  if (!globalSvgCanvas || !globalZoomBehavior) return;

  // Get current dimensions of the parent tree wrapping frame
  const viewerWidth = window.innerWidth;
  const viewerHeight = window.innerHeight;

  // D3 tree layout uses d.y as horizontal depth position and d.x as vertical elevation position
  const targetX = targetNode.y;
  const targetY = targetNode.x;

  // Calculate the midpoint translation coordinates
  // (Accounting for a generic ~120px card width offset so the center aligns right down the card middle)
  const translateX = (viewerWidth / 2) - targetX - 100;
  const translateY = (viewerHeight / 2) - targetY;

  // Compile the new D3 zoom identity matrix state
  const newTransform = d3.zoomIdentity
    .translate(translateX, translateY)
    .scale(1); // Set to default 1:1 scale zoom factor

  // Apply transition
  globalSvgCanvas.transition()
    .duration(durationTime)
    .call(globalZoomBehavior.transform, newTransform);
}
