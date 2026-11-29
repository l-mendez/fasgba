"use client"

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { ArrowLeft, Upload, ImageIcon, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { uploadProfesorImageAction } from "@/lib/actions/profesores"
import { apiCall } from "@/lib/utils/apiClient"
import type { ProfesorRow } from "@/lib/db-types"
import { compressImage } from "@/lib/image-compress"

interface Club {
  id: number
  name: string
}

interface FormData {
  titulo: string
  club_id: string
  anio_nacimiento: string
  modalidad: string
  zona: string
  biografia: string
  email: string
  telefono: string
  tarifa_horaria: string
}

interface NuevoProfesorClientProps {
  initialClubs: Club[]
}

export function NuevoProfesorClient({ initialClubs }: NuevoProfesorClientProps) {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [clubs] = useState<Club[]>(initialClubs)
  const [formData, setFormData] = useState<FormData>({
    titulo: "",
    club_id: "",
    anio_nacimiento: "",
    modalidad: "presencial",
    zona: "",
    biografia: "",
    email: "",
    telefono: "",
    tarifa_horaria: "",
  })
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({})
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      toast.error("El archivo es demasiado grande. El tamaño máximo es 5MB.")
      return
    }

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      toast.error("Tipo de archivo no válido. Solo se permiten imágenes JPG, PNG, GIF y WebP.")
      return
    }

    setSelectedImage(file)
    const reader = new FileReader()
    reader.onload = (e) => setImagePreview(e.target?.result as string)
    reader.readAsDataURL(file)
  }

  const removeImage = () => {
    setSelectedImage(null)
    setImagePreview(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const validateForm = () => {
    const errors: Record<string, string> = {}

    if (!formData.titulo.trim()) {
      errors.titulo = "El nombre es requerido"
    }

    if (formData.anio_nacimiento) {
      const year = parseInt(formData.anio_nacimiento, 10)
      if (isNaN(year) || year < 1900 || year > new Date().getFullYear()) {
        errors.anio_nacimiento = "Año de nacimiento no válido"
      }
    }

    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errors.email = "Email no válido"
    }

    setValidationErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setValidationErrors({})

    if (!validateForm()) {
      return
    }

    setIsLoading(true)

    try {
      const profesorData = {
        titulo: formData.titulo.trim(),
        club_id: formData.club_id && formData.club_id !== "none" ? parseInt(formData.club_id, 10) : null,
        anio_nacimiento: formData.anio_nacimiento ? parseInt(formData.anio_nacimiento, 10) : null,
        modalidad: formData.modalidad,
        zona: formData.zona.trim() || null,
        biografia: formData.biografia.trim() || null,
        email: formData.email.trim() || null,
        telefono: formData.telefono.trim() || null,
        tarifa_horaria: formData.tarifa_horaria.trim() || null,
      }

      const result = await apiCall<ProfesorRow>('/api/profesores', {
        method: 'POST',
        body: JSON.stringify(profesorData)
      })

      let photoFailed = false
      // Upload image if selected
      if (selectedImage && result?.id) {
        try {
          const imageForm = new FormData()
          imageForm.append('image', await compressImage(selectedImage))
          const uploadResult = await uploadProfesorImageAction(Number(result.id), imageForm)
          if (!uploadResult.ok) {
            throw new Error(uploadResult.error || 'No se pudo subir la foto')
          }
        } catch (uploadErr) {
          console.error('Error uploading photo:', uploadErr)
          photoFailed = true
          toast.error("Profesor creado, pero hubo un error al subir la foto")
        }
      }

      if (!photoFailed) toast.success("Profesor creado correctamente")
      router.push("/admin/profesores")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al crear el profesor")
    } finally {
      setIsLoading(false)
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    if (validationErrors[name]) {
      setValidationErrors((prev) => ({ ...prev, [name]: "" }))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/admin/profesores" aria-label="Volver" title="Volver">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-terracotta md:text-3xl">Nuevo profesor</h1>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Photo Section */}
        <div className="grid gap-2">
          <Label>Foto del profesor</Label>
          <div className="space-y-3">
            {imagePreview ? (
              <div className="relative inline-block">
                <Image
                  src={imagePreview}
                  alt="Vista previa"
                  width={128}
                  height={128}
                  unoptimized
                  className="h-32 w-32 object-cover rounded-lg border"
                />
                <button
                  type="button"
                  onClick={removeImage}
                  className="absolute -top-2 -right-2 rounded-full bg-destructive p-1 text-destructive-foreground hover:bg-destructive/90"
                  aria-label="Quitar foto"
                  title="Quitar foto"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div
                className="border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors hover:border-amber max-w-xs"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground">
                  Haz clic para subir una foto
                </p>
                <p className="text-xs text-muted-foreground">
                  JPG, PNG, GIF o WebP (máx. 5MB)
                </p>
              </div>
            )}
            {imagePreview && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="mr-2 h-4 w-4" />
                Cambiar foto
              </Button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/gif,image/webp"
              onChange={handleFileSelect}
              className="hidden"
            />
          </div>
        </div>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="titulo">Nombre del profesor *</Label>
            <Input
              id="titulo"
              name="titulo"
              value={formData.titulo}
              onChange={handleChange}
              placeholder="Ej: GM Roberto García"
              className={validationErrors.titulo ? "border-destructive" : ""}
            />
            {validationErrors.titulo && (
              <p className="text-sm text-destructive">{validationErrors.titulo}</p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="club_id">Club</Label>
            <Select
              value={formData.club_id}
              onValueChange={(value) => setFormData(prev => ({ ...prev, club_id: value }))}
            >
              <SelectTrigger>
                <SelectValue placeholder="Seleccionar club (opcional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sin club</SelectItem>
                {clubs.map((club) => (
                  <SelectItem key={club.id} value={String(club.id)}>
                    {club.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="anio_nacimiento">Año de nacimiento</Label>
            <Input
              id="anio_nacimiento"
              name="anio_nacimiento"
              type="number"
              value={formData.anio_nacimiento}
              onChange={handleChange}
              placeholder="Ej: 1985"
              min={1900}
              max={new Date().getFullYear()}
              className={validationErrors.anio_nacimiento ? "border-destructive" : ""}
            />
            {validationErrors.anio_nacimiento && (
              <p className="text-sm text-destructive">{validationErrors.anio_nacimiento}</p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="modalidad">Modalidad</Label>
            <Select
              value={formData.modalidad}
              onValueChange={(value) => setFormData(prev => ({ ...prev, modalidad: value }))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="presencial">Presencial</SelectItem>
                <SelectItem value="virtual">Virtual</SelectItem>
                <SelectItem value="ambos">Ambos</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="zona">Zona</Label>
            <Input
              id="zona"
              name="zona"
              value={formData.zona}
              onChange={handleChange}
              placeholder="Ej: Zona sur, Lomas de Zamora"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Correo electrónico</Label>
              <Input
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="Ej: profesor@email.com"
                className={validationErrors.email ? "border-destructive" : ""}
              />
              {validationErrors.email && (
                <p className="text-sm text-destructive">{validationErrors.email}</p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="telefono">Teléfono</Label>
              <Input
                id="telefono"
                name="telefono"
                type="tel"
                value={formData.telefono}
                onChange={handleChange}
                placeholder="Ej: +54 11 1234-5678"
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="tarifa_horaria">Tarifa horaria</Label>
            <Input
              id="tarifa_horaria"
              name="tarifa_horaria"
              value={formData.tarifa_horaria}
              onChange={handleChange}
              placeholder="Ej: $5000/hora, Consultar"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="biografia">Reseña biográfica</Label>
            <Textarea
              id="biografia"
              name="biografia"
              value={formData.biografia}
              onChange={handleChange}
              placeholder="Breve descripción del profesor, su experiencia y logros..."
              rows={5}
            />
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/admin/profesores")}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? "Creando..." : "Crear profesor"}
          </Button>
        </div>
      </form>
    </div>
  )
}
