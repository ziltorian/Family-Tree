export const placeFields=['Место рождения','Место жительства','Место смерти'] as const

export function placeFieldRole(label:string):number{
 const name=label.trim().toLocaleLowerCase('ru')
 if(name==='место проживания')return 1
 return placeFields.findIndex(field=>field.toLocaleLowerCase('ru')===name)
}
