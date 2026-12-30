(function(root){
  function configuredPrice(product,selection){
    if(!Array.isArray(selection)||!Array.isArray(product.modifierGroups)||!product.modifierGroups.length)return null;
    const groups=product.modifierGroups;
    const counts=new Map();
    for(const entry of selection){
      if(!Array.isArray(entry)||entry.length!==3)return null;
      const [gi,mi,n]=entry,key=gi+':'+mi;
      if(!entry.every(Number.isSafeInteger)||!groups[gi]?.items?.[mi]||n<1||counts.has(key))return null;
      counts.set(key,n);
    }
    let price=product.priceMinor;
    for(const [gi,g] of groups.entries()){
      const rules=g.restrictions;
      if(!rules||!Number.isInteger(rules.maxQuantity)||!Number.isInteger(rules.minQuantity)||rules.freeQuantity||!g.items?.length)return null;
      let total=0;
      for(const [mi,item] of g.items.entries()){
        const n=counts.get(gi+':'+mi)||0;
        const limits=item.restrictions||{};
        if(n<(limits.minQuantity||0)||n>(limits.maxQuantity||rules.maxQuantity))return null;
        if(n){
          if(!Number.isSafeInteger(item.priceMinor)||item.priceMinor<0||item.isHidden)return null;
          price+=item.priceMinor*Math.max(0,n-(limits.freeQuantity||0));
        }
        total+=n;
      }
      if(total<rules.minQuantity||total>rules.maxQuantity)return null;
    }
    return Number.isSafeInteger(price)&&price>=0?price:null;
  }
  if(typeof module==='object')module.exports=configuredPrice;
  else root.configuredPrice=configuredPrice;
})(globalThis);
